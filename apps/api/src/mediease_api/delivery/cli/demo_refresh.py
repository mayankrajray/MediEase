"""Bring the demo clinic's days up to date (issue #88; RUNBOOK 37a).

The bundled demo clinic (``make import-clinic DEMO=1``) is written with dates counted from the
import day, so after a few days its upcoming appointments have passed and Today is empty. This
adds, to the existing demo clinic only, the same invented data counted from today:

- the demo's past visits (written up, prescribed, billed and paid as in ``visits.csv``) on the
  days after the clinic's last completed visit, at most the demo's own 13 days back;
- a queue for today in each doctor's next session that has not ended: some patients arrived,
  some booked;
- the demo's upcoming appointments (``appointments.csv``), except for a patient who already has
  one from today on.

Running it again the same day adds nothing; running it every few days keeps a rolling two weeks.
Everything goes through the import's own writer, so the domain rules are the same. One
transaction; ``--dry-run`` checks and writes nothing; in staging and production the slug must
be typed (or ``--confirm``). Run it when nobody is booking in the demo clinic.

    python -m mediease_api.delivery.cli.demo_refresh [--dry-run] [--confirm SLUG]
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from functools import partial

from mediease_api.bootstrap import SeedDependencies, build_seed_dependencies
from mediease_api.config.settings import load_settings
from mediease_api.delivery.cli.import_clinic import (
    AppointmentSpec,
    Data,
    ImportProblem,
    Report,
    Row,
    _Refused,
    _Writer,
    demo_source,
    load,
)
from mediease_api.domain.appointments.appointment import Appointment
from mediease_api.domain.appointments.errors import AlreadyBooked
from mediease_api.domain.appointments.queue import transition
from mediease_api.domain.appointments.status import AppointmentStatus
from mediease_api.domain.clinics.doctor import Doctor
from mediease_api.domain.identity.membership import Role
from mediease_api.domain.patients.patient import Patient
from mediease_api.domain.scheduling.sessions import Session
from mediease_api.domain.shared.email import EmailAddress

# How far back the demo's history reaches (visits.csv starts at today-13).
HISTORY_DAYS = 14


@dataclass(frozen=True)
class QueueEntry:
    patient_ref: str
    doctor_email: str
    arrived_minutes_ago: int | None  # None: booked, not yet arrived


# Today's queue, in token order. None of them is in appointments.csv, so the week ahead stays
# booked, and only P02 is among the demo's last three days of visits.
TODAY = (
    QueueEntry("P03", "mentor.doctor@demo-clinic.example", 25),
    QueueEntry("P05", "mentor.doctor@demo-clinic.example", 10),
    QueueEntry("P02", "mentor.doctor@demo-clinic.example", None),
    QueueEntry("P17", "doctor.two@demo-clinic.example", 15),
)


def refresh(deps: SeedDependencies, data: Data, *, commit: bool) -> Report:
    """Add today's demo data to the existing demo clinic. Raises ``ImportProblem``."""
    now = deps.clock.now()
    report = Report(data.clinic.slug)
    with deps.uow as uow:
        _Refresher(deps, uow, data, _no_passwords, report, now).run()
        if commit:
            uow.commit()
    return report


def _no_passwords() -> str:
    raise AssertionError("a refresh creates no logins")


class _Refresher(_Writer):
    """The import's writer, pointed at the clinic the import already made."""

    def run(self) -> None:
        self._load_existing()
        last = self._last_completed_day()
        for visit in sorted(self.data.visits, key=lambda v: v.at):
            if last < visit.day < self.today and self._known(visit.patient_ref, "past visits"):
                self._skippable(visit.row, partial(self._visit, visit), "past visits")
        for entry in TODAY:
            if self._known(entry.patient_ref, "today's queue"):
                self._queue(entry)
        for upcoming in self.data.appointments:
            if self._known(upcoming.patient_ref, "upcoming appointments"):
                self._skippable(
                    upcoming.row, partial(self._next, upcoming), "upcoming appointments"
                )
        for booked, session, patient in self.upcoming:
            self._remind(booked, session, patient)
        self.report.counts.setdefault("past visits", 0)
        self.report.counts.setdefault("upcoming appointments", 0)

    # --- The clinic the import made ------------------------------------------------------------

    def _load_existing(self) -> None:
        spec = self.data.clinic
        clinic = self.uow.clinics.get_by_slug(spec.slug)
        if clinic is None:
            raise ImportProblem(
                f"no clinic '{spec.slug}' here; import it first: make import-clinic DEMO=1"
            )
        self.clinic = clinic
        self.staff = self.uow.tenant(clinic.id)
        for person in self.data.staff:
            user = self.uow.users.get_by_email(person.email)
            if user is None:
                raise ImportProblem(f"the demo login {person.row.where('email')} is missing")
            self.users[person.email.value] = user
            if person.practises:
                doctor = self.staff.doctors.get_for_user(user.id)
                if doctor is None:
                    raise ImportProblem(f"{person.row.where('email')}: no longer a doctor here")
                self.doctors[person.email.value] = doctor
        roles = {s.role: self.users[s.email.value] for s in self.data.staff}
        self.owner = roles[Role.OWNER]
        self.desk = roles.get(Role.FRONT_DESK, self.owner)
        self.ops = roles.get(None)
        self.services = {}
        for service in self.staff.fees.list_services():
            self.services.setdefault(service.kind, service.id)
        # The demo's patients, by phone and name (an erased one no longer matches).
        found = self.staff.patients.find_by_phones({p.phone for p in self.data.patients})
        by_key = {(p.phone.e164, p.full_name): p for p in found}
        for spec_patient in self.data.patients:
            patient = by_key.get((spec_patient.phone.e164, spec_patient.full_name))
            if patient is not None:
                self.patients[spec_patient.ref] = patient

    def _known(self, patient_ref: str, what: str) -> bool:
        if patient_ref in self.patients:
            return True
        self.report.notes.append(f"{what}: demo patient {patient_ref} is gone (erased?); skipped")
        return False

    def _last_completed_day(self) -> date:
        """The latest day before today with a completed visit; the history continues after it."""
        for back in range(1, HISTORY_DAYS + 1):
            day = self.today - timedelta(days=back)
            ids = [
                s.id
                for d in self.doctors.values()
                for s in self.staff.sessions.list_for_date(day, doctor_id=d.id)
            ]
            booked = self.staff.appointments.list_for_sessions(ids) if ids else []
            if any(a.status is AppointmentStatus.COMPLETED for a in booked):
                return day
        return self.today - timedelta(days=HISTORY_DAYS)

    # --- Bookings into sessions that may already have some -----------------------------------

    def _book(
        self,
        session: Session,
        patient: Patient,
        at: datetime | None,
        *,
        now: datetime,
        reason: str | None,
    ) -> Appointment:
        if session.id not in self.active:
            self.active[session.id] = list(
                self.staff.appointments.list_active_for_sessions([session.id])
            )
        return super()._book(session, patient, at, now=now, reason=reason)

    def _skippable(self, row: Row, step: Callable[[], None], what: str) -> None:
        """A patient already booked in that session is left as they are; other refusals stop."""

        def guarded() -> None:
            try:
                step()
            except AlreadyBooked:
                self.report.counts[f"{what} already booked"] += 1

        self._located(row, guarded)

    def _has_one_ahead(self, patient: Patient) -> bool:
        mine = [
            a for a in self.staff.appointments.list_for_patient(patient.id, limit=50) if a.is_active
        ]
        if not mine:
            return False
        sessions = self.staff.sessions.get_many({a.session_id for a in mine})
        return any(s.on_date >= self.today for s in sessions)

    def _next(self, spec: AppointmentSpec) -> None:
        if self._has_one_ahead(self.patients[spec.patient_ref]):
            self.report.counts["upcoming already booked"] += 1
            return
        self._upcoming(spec)

    def _queue(self, entry: QueueEntry) -> None:
        doctor: Doctor = self.doctors[EmailAddress.parse(entry.doctor_email).value]
        patient = self.patients[entry.patient_ref]
        if self._has_one_ahead(patient):
            self.report.counts["today's queue already booked"] += 1
            return
        try:
            session = self._session_at(doctor, self.today, None, generated_at=self.now)
        except _Refused:
            self.report.notes.append(
                f"today's queue: {doctor.display_name} has no session left today; run it "
                "earlier in the day for a queue"
            )
            return
        booked_at = self.now - timedelta(minutes=40)
        appointment = self._book(session, patient, None, now=booked_at, reason=None)
        if entry.arrived_minutes_ago is not None:
            transition(
                appointment,
                session,
                seen=appointment.status,
                to=AppointmentStatus.ARRIVED,
                now=self.now - timedelta(minutes=entry.arrived_minutes_ago),
                today=self.today,
            )
        self.staff.sessions.update(session)
        self.staff.appointments.add(appointment)
        self.report.counts["today's queue"] += 1


# --- The command ---------------------------------------------------------------------------------


def _confirmed(slug: str, env: str, confirm: str | None, ask: Callable[[str], str]) -> bool:
    if confirm is not None:
        return confirm == slug
    answer = ask(f"This adds today's demo data to '{slug}' in the {env} database. Type its slug: ")
    return answer.strip() == slug


def main(argv: Sequence[str] | None = None, *, ask: Callable[[str], str] = input) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="check everything, write nothing")
    parser.add_argument("--confirm", metavar="SLUG", help="the slug, instead of typing it")
    args = parser.parse_args(argv)

    settings = load_settings()
    deps = build_seed_dependencies(settings)
    try:
        data = load(demo_source(), now=deps.clock.now())
    except ImportProblem as problem:  # pragma: no cover - the bundled demo is tested
        print(f"demo-refresh: {problem}", file=sys.stderr)
        return 1
    if (
        settings.APP_ENV.is_deployed
        and not args.dry_run
        and not _confirmed(data.clinic.slug, settings.APP_ENV.value, args.confirm, ask)
    ):
        print("demo-refresh: not confirmed; nothing written", file=sys.stderr)
        return 2
    try:
        report = refresh(deps, data, commit=not args.dry_run)
    except ImportProblem as problem:
        print(f"demo-refresh: {problem}; nothing written", file=sys.stderr)
        return 1
    verb = "checked (dry run, nothing written)" if args.dry_run else "refreshed"
    print(f"demo-refresh: clinic '{report.slug}' {verb}")
    for name, count in report.counts.items():
        print(f"demo-refresh:   {count} {name}")
    for note in report.notes:
        print(f"demo-refresh: note: {note}")
    return 0


if __name__ == "__main__":  # pragma: no cover
    sys.exit(main())

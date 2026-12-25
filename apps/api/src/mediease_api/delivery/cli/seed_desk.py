"""The front desk's history for ``make seed`` (M10-P5a, issue #108; local only).

The rebuilt front desk screens show today's queue, patients seen this week, follow-ups due, bills
and dues. The plain seed gives ``sample-clinic`` six patients and one overdue follow-up, so this
adds to it, through the clinic importer's own writer (``import_clinic``) so every record obeys the
same domain rules as a real import:

- 18 more invented patients, and about six weeks of visits for them and for the seeded ones (not
  Deepa Nair, whose overdue follow-up the browser journeys book): each visit written up,
  prescribed and billed, most bills paid by Cash, UPI or Card, a few still due or part paid;
- follow-ups: some already due, some ahead (reminded as the importer does);
- a queue for today in the doctor's session running now: one patient seen, two arrived, three
  booked. With no session running (outside 10:00-13:00), an extra session from about an hour ago
  is added for the rest of the day, as the browser journeys do, so the queue is always live;
- three bookings in the coming days.

The history is written once (while its first patient is missing). Today's queue and the bookings
ahead are added on every run for the patients with none from today on, so seeding again on a
later day gives that day a queue too. Every name and ``+91900000xxxx`` number is invented
(CLAUDE.md "No real patient data outside production"). ``seed.main`` runs this after the plain
seed, ``APP_ENV=local`` only.
"""

from __future__ import annotations

import tempfile
from dataclasses import dataclass, field, replace
from datetime import date, datetime, timedelta
from functools import partial
from pathlib import Path
from zoneinfo import ZoneInfo

from mediease_api.application.scheduling.generation import generate, neighbours, plan_for
from mediease_api.bootstrap import SeedDependencies
from mediease_api.delivery.cli import import_clinic
from mediease_api.delivery.cli.import_clinic import (
    TIMEZONE,
    AppointmentSpec,
    Data,
    ImportProblem,
    Report,
    VisitSpec,
    _Refused,
    _Writer,
)
from mediease_api.delivery.cli.seed_ops import _write
from mediease_api.domain.appointments.appointment import Appointment
from mediease_api.domain.appointments.errors import AlreadyBooked
from mediease_api.domain.appointments.queue import transition
from mediease_api.domain.appointments.status import AppointmentStatus
from mediease_api.domain.clinics.doctor import Doctor
from mediease_api.domain.identity.membership import Role
from mediease_api.domain.patients.patient import Patient
from mediease_api.domain.scheduling.blocks import BlockShape
from mediease_api.domain.scheduling.exceptions import ScheduleException
from mediease_api.domain.scheduling.mode import BookingMode
from mediease_api.domain.scheduling.sessions import (
    PlannedSession,
    Session,
    SessionStatus,
    overlaps,
    session_bounds,
)
from mediease_api.domain.shared.errors import DomainError

SLUG = "sample-clinic"  # seed.DEMO_SLUG (imported there, so not imported from there)
OWNER = f"owner@{SLUG}.example"
DOCTOR = f"doctor@{SLUG}.example"
DESK = f"desk@{SLUG}.example"
CONSULTATION = 500
FOLLOW_UP = 300
# A revisit within this many days is billed as a follow-up.
REVISIT_DAYS = 21
# The seeded weekly block (seed._SEED_BLOCK); a past day before the schedule existed gets one too.
BLOCK_START, BLOCK_END, BLOCK_CAPACITY = "10:00", "13:00", 40
# Today's extra session, when none is running: from about an hour ago, for up to four hours.
EXTRA_BEFORE = timedelta(hours=1)
EXTRA_LENGTH = timedelta(hours=4)
EXTRA_MINIMUM = timedelta(minutes=45)


@dataclass(frozen=True)
class Person:
    ref: str
    full_name: str
    phone: str
    sex: str
    age: int
    guardian: str = ""
    language: str = "en"
    existing: bool = False  # one of seed._PATIENTS, matched by phone and name


@dataclass(frozen=True)
class History:
    ref: str
    days_ago: tuple[int, ...]  # oldest first
    # The last visit's follow-up, in days from today: negative is due, positive is ahead.
    follow_up: int | None = None
    # The last bill: None paid in full; 0 still due; rupees part paid in cash.
    last_paid: int | None = None


PEOPLE: tuple[Person, ...] = (
    Person("E1", "Asha Rao", "+919000000101", "FEMALE", 36, existing=True),
    Person("E2", "Arun Rao", "+919000000101", "MALE", 38, existing=True),
    Person("E3", "Meera Rao", "+919000000101", "FEMALE", 6, "Asha Rao", existing=True),
    Person("E4", "Bina Shah", "+919000000102", "FEMALE", 47, existing=True),
    Person("E5", "Chetan Verma", "+919000000103", "MALE", 50, language="hi", existing=True),
    Person("N01", "Ravi Menon", "+919000000201", "MALE", 52),
    Person("N02", "Sunita Pillai", "+919000000202", "FEMALE", 45),
    Person("N03", "Farhan Qureshi", "+919000000203", "MALE", 31),
    Person("N04", "Lakshmi Iyengar", "+919000000204", "FEMALE", 67),
    Person("N05", "Gaurav Bhatt", "+919000000205", "MALE", 38),
    Person("N06", "Nandini Sen", "+919000000206", "FEMALE", 29),
    Person("N07", "Suresh Yadav", "+919000000207", "MALE", 58, language="hi"),
    Person("N08", "Priya Malhotra", "+919000000208", "FEMALE", 34),
    Person("N09", "Tanvir Ali", "+919000000209", "MALE", 44),
    Person("N10", "Kabir Ahuja", "+919000000210", "MALE", 9, "Ritu Ahuja"),
    Person("N11", "Ritu Ahuja", "+919000000210", "FEMALE", 36),
    Person("N12", "Shalini Dubey", "+919000000212", "FEMALE", 50, language="hi"),
    Person("N13", "Manoj Pandey", "+919000000213", "MALE", 61),
    Person("N14", "Zoya Khan", "+919000000214", "FEMALE", 24),
    Person("N15", "Hemant Kulkarni", "+919000000215", "MALE", 47),
    Person("N16", "Divya Reddy", "+919000000216", "FEMALE", 27),
    Person("N17", "Omkar Patil", "+919000000217", "MALE", 33),
    Person("N18", "Sarita Bose", "+919000000218", "FEMALE", 55),
)
FIRST_NEW = "N01"  # its presence means the history is already written

HISTORY: tuple[History, ...] = (
    History("E1", (38, 24, 5)),
    History("E2", (30,)),
    History("E3", (33, 26, 3)),
    History("E4", (16,), follow_up=-4),
    History("E5", (20, 2), last_paid=0),
    History("N01", (35, 14)),
    History("N02", (27,)),
    History("N04", (40, 19)),
    History("N06", (12,)),
    History("N07", (41, 18), follow_up=-3),
    History("N08", (11,), follow_up=-5),
    History("N09", (22, 9), follow_up=-2),
    History("N10", (4,), follow_up=6),
    History("N11", (25, 4)),
    History("N12", (31, 6)),
    History("N13", (39, 13, 1), follow_up=7),
    History("N14", (8,)),
    History("N15", (1,), last_paid=0),
    History("N16", (17, 3), last_paid=0),
    History("N17", (6,), last_paid=200),
    History("N18", (29, 15, 2)),
)


@dataclass(frozen=True)
class QueueEntry:
    ref: str
    arrived_minutes_ago: int | None  # None: booked, not yet arrived
    seen: bool = False  # seen and done: a visit written today


# In token order. None of them has a follow-up due or a booking ahead.
TODAY: tuple[QueueEntry, ...] = (
    QueueEntry("N01", 40, seen=True),
    QueueEntry("N02", 25),
    QueueEntry("N03", 10),
    QueueEntry("N04", None),
    QueueEntry("N05", None),
    QueueEntry("N06", None),
)
# Days ahead (a Sunday moves to the Monday).
AHEAD: tuple[tuple[str, int, str], ...] = (
    ("N12", 1, "Blood pressure review"),
    ("N14", 2, "Skin review"),
    ("N18", 4, "Routine check"),
)

# Invented placeholders, as in seed_portal (CLAUDE.md "no medical advice"): complaint, diagnosis,
# and one medicine (name, form, dose, frequency, timing, days, quantity).
Medicine = tuple[str, str, str, str, str, int, int]
CASES: tuple[tuple[str, str, Medicine], ...] = (
    (
        "Fever",
        "Viral fever",
        ("Sample Tablet P", "Tablet", "1 tablet", "1-0-1", "AFTER_FOOD", 5, 10),
    ),
    (
        "Cough and cold",
        "Upper respiratory infection",
        ("Sample Syrup C", "Syrup", "10 ml", "1-0-1", "AFTER_FOOD", 5, 1),
    ),
    ("Headache", "Tension headache", ("Sample Tablet T", "Tablet", "1 tablet", "SOS", "", 0, 4)),
    (
        "Stomach ache",
        "Gastritis",
        ("Sample Capsule G", "Capsule", "1 capsule", "1-0-0", "BEFORE_FOOD", 7, 7),
    ),
    (
        "Blood pressure review",
        "Hypertension, on review",
        ("Sample Tablet B", "Tablet", "1 tablet", "1-0-0", "AFTER_FOOD", 30, 30),
    ),
    (
        "Skin rash",
        "Contact dermatitis",
        ("Sample Cream D", "Cream", "Thin layer", "1-0-1", "", 7, 1),
    ),
    (
        "Sore throat",
        "Pharyngitis",
        ("Sample Lozenge S", "Lozenge", "1 lozenge", "1-0-1", "AFTER_FOOD", 3, 6),
    ),
    ("Knee pain", "Knee strain", ("Sample Gel K", "Gel", "Thin layer", "1-0-1", "", 7, 1)),
)
MODES = ("CASH", "UPI", "UPI", "CARD", "CASH", "UPI")


@dataclass
class DeskSeedReport:
    history: bool = False
    counts: dict[str, int] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)


# --- The importer's files ------------------------------------------------------------------------


def _back(today: date, days: int, taken: set[date]) -> date:
    """``days`` before today, moved back off Sundays (no session) and off days already used."""
    day = today - timedelta(days=days)
    while day.weekday() == 6 or day in taken:
        day -= timedelta(days=1)
    return day


def _ahead(today: date, days: int) -> date:
    day = today + timedelta(days=days)
    while day.weekday() == 6:
        day += timedelta(days=1)
    return day


def _relative(today: date, day: date) -> str:
    offset = (day - today).days
    return "today" if offset == 0 else f"today{offset:+d}"


def write_frame(folder: Path) -> None:
    """The clinic, staff and schedule files. They only satisfy the importer's checks: the writer
    below uses the clinic and logins the plain seed made (seed_doctor.py shares them)."""
    _write(
        folder,
        "clinic.csv",
        ("name", "slug", "booking_mode"),
        [("Sample Clinic", SLUG, "TOKENS")],
    )
    _write(
        folder,
        "staff.csv",
        (
            "email",
            "full_name",
            "role",
            "practises",
            "qualification",
            "registration_number",
            "registration_council",
        ),
        [
            (OWNER, "Sample Owner", "OWNER", "no", "", "", ""),
            (
                DOCTOR,
                "Dr. Sample Doctor",
                "DOCTOR",
                "yes",
                "MBBS",
                "SAMPLE-0001",
                "Sample State Medical Council",
            ),
            (DESK, "Sample Front Desk", "FRONT_DESK", "no", "", "", ""),
        ],
    )
    _write(
        folder,
        "schedules.csv",
        ("doctor_email", "weekday", "start", "end", "capacity"),
        [(DOCTOR, d, BLOCK_START, BLOCK_END, BLOCK_CAPACITY) for d in import_clinic.WEEKDAYS[:6]],
    )


def build_folder(folder: Path, today: date) -> None:
    """``sample-clinic`` as the importer's CSV files (docs/specs/clinic-import.md).

    ``VT`` is the template of today's seen patient, re-dated at run time (a visit file only holds
    past visits)."""
    write_frame(folder)
    _write(
        folder,
        "patients.csv",
        (
            "ref",
            "full_name",
            "phone",
            "sex",
            "age_years",
            "guardian_name",
            "language",
            "whatsapp_consent",
        ),
        [
            (p.ref, p.full_name, p.phone, p.sex, p.age, p.guardian, p.language, "yes")
            for p in PEOPLE
        ],
    )

    visits: list[tuple[object, ...]] = []
    items: list[tuple[object, ...]] = []
    lines: list[tuple[object, ...]] = []
    payments: list[tuple[object, ...]] = []
    per_day: dict[date, int] = {}
    taken: dict[str, set[date]] = {}
    number = 0

    def visit(ref: str, patient: str, day: date, follow: date | None, paid: int | None) -> None:
        nonlocal number
        slot = per_day.get(day, 0)
        per_day[day] = slot + 1
        clock = f"{10 + slot * 15 // 60:02d}:{slot * 15 % 60:02d}"
        complaint, diagnosis, medicine = CASES[number % len(CASES)]
        visits.append(
            (
                ref,
                patient,
                DOCTOR,
                _relative(today, day),
                clock,
                complaint,
                diagnosis,
                "" if follow is None else _relative(today, follow),
                "Enough water",
                "Regular sleep",
                "Fever over 3 days",
            )
        )
        name, form, dose, frequency, timing, days, quantity = medicine
        items.append(
            (
                ref,
                name,
                form,
                dose,
                frequency,
                timing,
                days or "",
                "DAYS" if days else "UNTIL_REVIEW",
                quantity,
            )
        )
        earlier = sorted(d for d in taken.get(patient, set()) if d < day)
        revisit = bool(earlier) and (day - earlier[-1]).days <= REVISIT_DAYS
        lines.append(
            (
                ref,
                "Follow-up" if revisit else "Consultation",
                FOLLOW_UP if revisit else CONSULTATION,
                "FOLLOW_UP" if revisit else "CONSULTATION",
            )
        )
        if paid is None:
            payments.append((ref, MODES[number % len(MODES)], ""))
        elif paid > 0:
            payments.append((ref, "CASH", paid))
        number += 1

    for history in HISTORY:
        used = taken.setdefault(history.ref, set())
        days = [_back(today, d, used | {today}) for d in history.days_ago]
        for index, day in enumerate(days):
            used.add(day)
            last = index == len(days) - 1
            follow = None
            if last and history.follow_up is not None:
                follow = today + timedelta(days=history.follow_up)
                if follow <= day:  # moved off a Sunday onto its follow-up: a day after it
                    follow = day + timedelta(days=1)
            visit(
                f"{history.ref}-{index + 1}",
                history.ref,
                day,
                follow,
                history.last_paid if last else None,
            )
    visit("VT", TODAY[0].ref, _back(today, 1, set()), None, None)

    _write(
        folder,
        "visits.csv",
        (
            "ref",
            "patient_ref",
            "doctor_email",
            "date",
            "time",
            "chief_complaint",
            "diagnosis",
            "follow_up_date",
            "advice_diet",
            "advice_activity",
            "advice_return_if",
        ),
        visits,
    )
    _write(
        folder,
        "prescription_items.csv",
        (
            "visit_ref",
            "medicine_name",
            "form",
            "dose",
            "frequency",
            "timing",
            "duration_days",
            "duration_kind",
            "quantity",
        ),
        items,
    )
    _write(
        folder,
        "bill_lines.csv",
        ("visit_ref", "description", "amount_rupees", "service"),
        lines,
    )
    _write(folder, "payments.csv", ("visit_ref", "mode", "amount_rupees"), payments)
    _write(
        folder,
        "appointments.csv",
        ("patient_ref", "doctor_email", "date", "reason"),
        [(ref, DOCTOR, _relative(today, _ahead(today, days)), why) for ref, days, why in AHEAD],
    )


# --- The writer, pointed at the plain seed's clinic --------------------------------------------


def _no_passwords() -> str:
    raise AssertionError("the front desk history creates no logins")


class _DeskWriter(_Writer):
    history = False

    def run(self) -> None:
        self._load_existing()
        if self.history:
            self._new_patients()
            for spec in sorted(self.data.visits, key=lambda v: v.at):
                if spec.ref != "VT":
                    self._past(spec)
        self._today()
        for upcoming in self.data.appointments:
            if upcoming.patient_ref in self.patients:
                self._located(upcoming.row, partial(self._next, upcoming))
        for booked, session, patient in self.upcoming:
            self._remind(booked, session, patient)
        self.uow.clinics.update(self.clinic)

    def _load_existing(self) -> None:
        found = self.uow.clinics.get_by_slug(SLUG)
        if found is None:
            raise ImportProblem(f"no clinic '{SLUG}' here; the plain seed makes it first")
        clinic = self.uow.clinics.get(found.id, for_update=True)  # the patient code counter
        assert clinic is not None
        self.clinic = clinic
        self.staff = self.uow.tenant(clinic.id)
        for person in self.data.staff:
            user = self.uow.users.get_by_email(person.email)
            if user is None:
                raise ImportProblem(f"the seeded login {person.email.value} is missing")
            self.users[person.email.value] = user
            if person.practises:
                doctor = self.staff.doctors.get_for_user(user.id)
                if doctor is None:
                    raise ImportProblem(f"{person.email.value} is no longer a doctor here")
                self.doctors[person.email.value] = doctor
        roles = {s.role: self.users[s.email.value] for s in self.data.staff}
        self.owner = roles[Role.OWNER]
        self.desk = roles[Role.FRONT_DESK]
        self.ops = None
        self.services = {}
        for service in self.staff.fees.list_services():
            self.services.setdefault(service.kind, service.id)
        found_patients = self.staff.patients.find_by_phones({p.phone for p in self.data.patients})
        by_key = {(p.phone.e164, p.full_name): p for p in found_patients}
        for spec in self.data.patients:
            patient = by_key.get((spec.phone.e164, spec.full_name))
            if patient is not None:
                self.patients[spec.ref] = patient
        # A seeded patient erased since (no longer matched) gets no history.
        visits = [
            v
            for v in self.data.visits
            if v.patient_ref in self.patients or not _is_existing(v.patient_ref)
        ]
        self.data = replace(self.data, visits=visits)

    def _past(self, spec: VisitSpec) -> None:
        """One past visit. A day the local database already closed (an earlier leave, say) or a
        patient already booked then is skipped, not a reason to stop the seed."""
        try:
            self._visit(spec)
        except (DomainError, _Refused):
            self.report.counts["past visits skipped"] += 1

    def _new_patients(self) -> None:
        """The new people only (the plain seed's are matched); each registered before their
        first visit, as the importer does."""
        everyone = self.data.patients
        missing = [p for p in everyone if p.ref not in self.patients and not _is_existing(p.ref)]
        self.data = replace(self.data, patients=missing)
        self._patients()
        self.data = replace(self.data, patients=everyone)

    # --- Sessions: past days before the schedule existed, and bookings beside others' ----------

    def _session_at(
        self, doctor: Doctor, day: date, at: datetime | None, *, generated_at: datetime
    ) -> Session:
        if day < self.today and at is not None:
            for session in self.staff.sessions.list_for_date(day, doctor_id=doctor.id):
                if (
                    session.status is SessionStatus.OPEN
                    and session.starts_at <= at < session.ends_at
                ):
                    return session
            try:
                return super()._session_at(doctor, day, at, generated_at=generated_at)
            except _Refused:
                return self._past_block(doctor, day, generated_at)
        return super()._session_at(doctor, day, at, generated_at=generated_at)

    def _past_block(self, doctor: Doctor, day: date, at: datetime) -> Session:
        """The seeded morning block on a day before the doctor's schedule started (a fresh
        database's schedule is valid from the day it was seeded)."""
        shape = BlockShape(
            import_clinic.parse_clock(BLOCK_START),
            import_clinic.parse_clock(BLOCK_END),
            slot_minutes=15,
            capacity=BLOCK_CAPACITY,
        )
        starts, ends = session_bounds(day, shape, self.clinic.timezone)
        plan = PlannedSession(
            doctor.id, day, starts, ends, BookingMode.TOKENS, None, BLOCK_CAPACITY
        )
        session = Session.from_plan(plan, id=self.ids.new_id(), clinic_id=self.clinic.id, now=at)
        self.staff.sessions.add_missing([session])
        return session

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
            return
        try:
            self._upcoming(spec)
        except (_Refused, AlreadyBooked):
            self.report.notes.append(f"no session for a booking on {spec.day.isoformat()}")

    # --- Today's queue -----------------------------------------------------------------------

    def _today(self) -> None:
        doctor = self.doctors[DOCTOR]
        entries = [
            e
            for e in TODAY
            if e.ref in self.patients and not self._has_one_ahead(self.patients[e.ref])
        ]
        if not entries:
            return
        found = self._today_session(doctor)
        if found is None:
            self.report.notes.append("no session left today for a queue; seed again tomorrow")
            return
        session, running = found
        for entry in entries:
            patient = self.patients[entry.ref]
            seen_at = self.now - timedelta(minutes=entry.arrived_minutes_ago or 0)
            if entry.seen and running and session.starts_at <= seen_at - timedelta(minutes=15):
                template = next(v for v in self.data.visits if v.ref == "VT")
                self._visit(replace(template, day=self.today, at=seen_at, follow_up_date=None))
                # The visit booked through its own copy of the session: read its token counter.
                fresh = self.staff.sessions.get(session.id)
                assert fresh is not None
                session = fresh
                self.report.counts["today's queue"] += 1
                continue
            appointment = self._book(
                session, patient, None, now=self.now - timedelta(minutes=50), reason=None
            )
            if entry.arrived_minutes_ago is not None and running:
                transition(
                    appointment,
                    session,
                    seen=appointment.status,
                    to=AppointmentStatus.ARRIVED,
                    now=seen_at,
                    today=self.today,
                )
            self.staff.sessions.update(session)
            self.staff.appointments.add(appointment)
            self.report.counts["today's queue"] += 1

    def _today_session(self, doctor: Doctor) -> tuple[Session, bool] | None:
        """The session running now (True), else a new extra one from about an hour ago (True),
        else today's next one (False: bookings only, nobody has arrived yet)."""
        generate(
            self.staff,
            clinic=self.clinic,
            doctor=doctor,
            on_date=self.today,
            ids=self.ids,
            now=self.now,
        )
        sessions = self._today_sessions(doctor)
        for session in sessions:
            if session.starts_at <= self.now < session.ends_at - timedelta(minutes=10):
                return session, True
        extra = self._extra(doctor, sessions)
        if extra is not None:
            return extra, True
        later = [s for s in sessions if s.starts_at > self.now]
        return (later[0], False) if later else None

    def _today_sessions(self, doctor: Doctor) -> list[Session]:
        return sorted(
            (
                s
                for s in self.staff.sessions.list_for_date(self.today, doctor_id=doctor.id)
                if s.status is SessionStatus.OPEN
            ),
            key=lambda s: s.starts_at,
        )

    def _extra(self, doctor: Doctor, sessions: list[Session]) -> Session | None:
        """An extra session today, as the browser journeys add one: not overlapping any planned
        session, ending before midnight."""
        zone = ZoneInfo(self.clinic.timezone)
        day_start = datetime.combine(self.today, datetime.min.time(), tzinfo=zone)
        start = max(self.now - EXTRA_BEFORE, day_start.astimezone(self.now.tzinfo))
        start = start.replace(minute=start.minute - start.minute % 15, second=0, microsecond=0)
        start = max([start] + [s.ends_at for s in sessions if s.ends_at <= self.now])
        end = start + EXTRA_LENGTH
        end = min([end] + [s.starts_at for s in sessions if s.starts_at > self.now])
        end = min(end, (day_start + timedelta(hours=23, minutes=45)).astimezone(start.tzinfo))
        if end - self.now < EXTRA_MINIMUM:
            return None
        shape = BlockShape(
            start.astimezone(zone).time(),
            end.astimezone(zone).time(),
            slot_minutes=15,
            capacity=BLOCK_CAPACITY,
        )
        wanted = session_bounds(self.today, shape, self.clinic.timezone)
        for day in neighbours(self.today):
            for planned in plan_for(self.staff, self.clinic, doctor.id, day):
                if overlaps(wanted, (planned.starts_at, planned.ends_at)):
                    return None
        self.staff.schedule_exceptions.add(
            ScheduleException.extra(
                id=self.ids.new_id(),
                clinic_id=self.clinic.id,
                doctor_id=doctor.id,
                on_date=self.today,
                shape=shape,
                mode=self.clinic.booking_mode,
                now=self.now,
                note="Seeded queue",
            )
        )
        generate(
            self.staff,
            clinic=self.clinic,
            doctor=doctor,
            on_date=self.today,
            ids=self.ids,
            now=self.now,
        )
        self.report.counts["extra sessions"] += 1
        return next((s for s in self._today_sessions(doctor) if s.starts_at == wanted[0]), None)


def _is_existing(ref: str) -> bool:
    return any(p.ref == ref and p.existing for p in PEOPLE)


def seed_desk_history(deps: SeedDependencies) -> DeskSeedReport:
    """``sample-clinic``'s history once, and today's queue and bookings ahead each run."""
    now = deps.clock.now()
    today = now.astimezone(ZoneInfo(TIMEZONE)).date()
    with tempfile.TemporaryDirectory(prefix="seed-desk-") as tmp:
        folder = Path(tmp)
        build_folder(folder, today)
        data: Data = import_clinic.load(folder, now=now)
    report = Report(SLUG)
    with deps.uow as uow:
        writer = _DeskWriter(deps, uow, data, _no_passwords, report, now)
        first = next(p for p in data.patients if p.ref == FIRST_NEW)
        clinic = uow.clinics.get_by_slug(SLUG)
        if clinic is None:
            return DeskSeedReport(notes=[f"no clinic '{SLUG}'"])
        writer.history = not any(
            p.full_name == first.full_name
            for p in uow.tenant(clinic.id).patients.find_by_phones({first.phone})
        )
        writer.run()
        uow.commit()
    skipped = report.counts.get("past visits skipped", 0)
    if skipped:
        report.notes.append(f"{skipped} past visits skipped (their day is closed here)")
    return DeskSeedReport(history=writer.history, counts=dict(report.counts), notes=report.notes)

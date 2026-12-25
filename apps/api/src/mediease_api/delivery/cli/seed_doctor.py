"""The doctor's locked consultation for ``make seed`` (M10-P5b, issue #110; local only).

The rebuilt consultation screen shows a finished visit as read-only cards: the notes and vitals,
the issued prescription with its follow-up and that follow-up's reminder, the patient's link,
addenda and reports. The front desk history (seed_desk.py) writes visits with a complaint, a
diagnosis and one medicine only, and no reminder for a follow-up already past. So this adds one
invented patient for the sample doctor at ``sample-clinic``, once, through the same writer:

- three visits over about five weeks, each prescribed and billed (paid);
- the latest, nine days ago and so locked (24 hours after completion), written up in full: the
  complaint, findings, diagnosis, notes and vitals, two medicines, and a follow-up date two days
  ago whose WhatsApp reminder failed;
- an addendum on that visit two days after it.

Every name and ``+91900000xxxx`` number is invented (CLAUDE.md "No real patient data outside
production"); the clinical words are placeholders, not advice. The patient is skipped when
already there, so running ``make seed`` again adds nothing. ``seed.main`` runs this after the
front desk history, ``APP_ENV=local`` only.
"""

from __future__ import annotations

import tempfile
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from mediease_api.bootstrap import SeedDependencies
from mediease_api.delivery.cli import import_clinic
from mediease_api.delivery.cli.import_clinic import TIMEZONE, Data, Report, _Refused
from mediease_api.delivery.cli.seed_desk import (
    CONSULTATION,
    DOCTOR,
    FOLLOW_UP,
    MODES,
    SLUG,
    _back,
    _DeskWriter,
    _no_passwords,
    _relative,
    write_frame,
)
from mediease_api.delivery.cli.seed_ops import _write
from mediease_api.domain.messaging.errors import MSG_PROVIDER_UNAVAILABLE
from mediease_api.domain.reminders.reminder import Reminder, ReminderSource
from mediease_api.domain.reminders.rules import follow_up_due_at
from mediease_api.domain.shared.errors import DomainError

REF = "D1"
PATIENT_NAME = "Kiran Joshi"
PHONE = "+919000000301"
# Days before today, oldest first; the last is the locked consultation.
VISIT_DAYS = (36, 20, 9)
# The last visit's follow-up, in days after it: in the past, so it is due.
FOLLOW_UP_AFTER = 7
# After the front desk's morning visits (10:00 onwards, every 15 minutes).
VISIT_TIME = "12:40"
ADDENDUM = "Phoned the patient on day 4: the fever had settled. Review kept as planned."


@dataclass(frozen=True)
class Case:
    complaint: str
    findings: str
    diagnosis: str
    notes: str
    # name, form, dose, frequency, timing, days, quantity
    medicines: tuple[tuple[str, str, str, str, str, int, int], ...]


CASES: tuple[Case, ...] = (
    Case(
        "Tiredness",
        "Pale conjunctiva",
        "Fatigue, under review",
        "",
        (("Sample Tablet F", "Tablet", "1 tablet", "1-0-0", "AFTER_FOOD", 30, 30),),
    ),
    Case(
        "Tiredness review",
        "Better colour",
        "Fatigue, improving",
        "",
        (("Sample Tablet F", "Tablet", "1 tablet", "1-0-0", "AFTER_FOOD", 30, 30),),
    ),
    Case(
        "Fever and body ache for 2 days",
        "Throat congested; chest clear",
        "Viral fever",
        "Placeholder note for the seeded consultation.",
        (
            ("Sample Tablet P", "Tablet", "1 tablet", "1-0-1", "AFTER_FOOD", 5, 10),
            ("Sample Syrup C", "Syrup", "10 ml", "0-0-1", "AFTER_FOOD", 5, 1),
        ),
    ),
)
# The locked visit's vitals: invented, within the domain's ranges.
VITALS = {
    "bp_systolic": 128,
    "bp_diastolic": 84,
    "pulse": 86,
    "spo2": 98,
    "temp_c": "38.2",
    "weight_kg": "62",
}


@dataclass
class DoctorSeedReport:
    added: bool = False
    notes: list[str] = field(default_factory=list)


def visit_days(today: date) -> list[date]:
    """The visits' days, off Sundays (no session), oldest first."""
    taken: set[date] = set()
    days = []
    for back in VISIT_DAYS:
        day = _back(today, back, taken)
        taken.add(day)
        days.append(day)
    return days


def build_folder(folder: Path, today: date) -> None:
    """The patient and visits as the importer's CSV files (docs/specs/clinic-import.md)."""
    write_frame(folder)
    _write(
        folder,
        "patients.csv",
        ("ref", "full_name", "phone", "sex", "age_years", "language", "whatsapp_consent"),
        [(REF, PATIENT_NAME, PHONE, "FEMALE", 54, "hi", "yes")],
    )
    days = visit_days(today)
    last = len(days) - 1
    vitals = ("bp_systolic", "bp_diastolic", "pulse", "spo2", "temp_c", "weight_kg")
    visits = []
    for index, (day, case) in enumerate(zip(days, CASES, strict=True)):
        follow = day + timedelta(days=FOLLOW_UP_AFTER) if index == last else None
        visits.append(
            (
                f"{REF}-{index + 1}",
                REF,
                DOCTOR,
                _relative(today, day),
                VISIT_TIME,
                case.complaint,
                case.findings,
                case.diagnosis,
                case.notes,
                *(VITALS[k] if index == last else "" for k in vitals),
                "" if follow is None else _relative(today, follow),
                "Enough water",
                "Rest at home",
                "Fever over 3 days",
            )
        )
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
            "findings",
            "diagnosis",
            "notes",
            *vitals,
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
        [
            (f"{REF}-{index + 1}", name, form, dose, freq, timing, days_, "DAYS", qty)
            for index, case in enumerate(CASES)
            for (name, form, dose, freq, timing, days_, qty) in case.medicines
        ],
    )
    _write(
        folder,
        "bill_lines.csv",
        ("visit_ref", "description", "amount_rupees", "service"),
        [
            (f"{REF}-1", "Consultation", CONSULTATION, "CONSULTATION"),
            (f"{REF}-2", "Follow-up", FOLLOW_UP, "FOLLOW_UP"),
            (f"{REF}-3", "Consultation", CONSULTATION, "CONSULTATION"),
        ],
    )
    _write(
        folder,
        "payments.csv",
        ("visit_ref", "mode", "amount_rupees"),
        [(f"{REF}-{i + 1}", MODES[i], "") for i in range(len(CASES))],
    )


class _DoctorWriter(_DeskWriter):
    """The front desk's writer, for this one patient: no queue and no bookings."""

    added = False

    def run(self) -> None:
        self._load_existing()
        if REF in self.patients:
            return
        self._new_patients()
        for spec in sorted(self.data.visits, key=lambda v: v.at):
            self._visit(spec)
        self._failed_reminder_and_addendum()
        self.uow.clinics.update(self.clinic)
        self.added = True

    def _failed_reminder_and_addendum(self) -> None:
        """The importer reminds only about follow-ups still ahead, and writes no addenda."""
        doctor = self.doctors[DOCTOR]
        assert doctor.user_id is not None
        patient = self.patients[REF]
        issued = self.staff.prescriptions.list_issued_for_patient(patient.id, limit=10)
        rx = max(issued, key=lambda r: r.issued_at or self.now)
        assert rx.issued_at is not None and rx.follow_up_date is not None
        due = follow_up_due_at(rx.follow_up_date, TIMEZONE, rx.issued_at)
        reminder = Reminder.schedule(
            id=self.ids.new_id(),
            clinic_id=self.clinic.id,
            patient_id=patient.id,
            doctor_id=rx.doctor_id,
            source=ReminderSource.PRESCRIPTION,
            source_id=rx.id,
            follow_up_date=rx.follow_up_date,
            due_at=due,
            created_by=doctor.user_id,
            now=rx.issued_at,
        )
        reminder.failed(MSG_PROVIDER_UNAVAILABLE, due)
        self.staff.reminders.add(reminder)
        visit = self.staff.visits.get(rx.visit_id)
        assert visit is not None and visit.completed_at is not None
        self.staff.visit_addenda.add(
            visit.addendum(
                id=self.ids.new_id(),
                author_user_id=doctor.user_id,
                body=ADDENDUM,
                now=visit.completed_at + timedelta(days=2),
            )
        )


def seed_doctor_history(deps: SeedDependencies) -> DoctorSeedReport:
    """The doctor's patient with a locked consultation at ``sample-clinic``, once."""
    now = deps.clock.now()
    today = now.astimezone(ZoneInfo(TIMEZONE)).date()
    with tempfile.TemporaryDirectory(prefix="seed-doctor-") as tmp:
        folder = Path(tmp)
        build_folder(folder, today)
        data: Data = import_clinic.load(folder, now=now)
    with deps.uow as uow:
        if uow.clinics.get_by_slug(SLUG) is None:
            return DoctorSeedReport(notes=[f"no clinic '{SLUG}'"])
        writer = _DoctorWriter(deps, uow, data, _no_passwords, Report(SLUG), now)
        try:
            writer.run()
        except (DomainError, _Refused) as error:
            # A day this local database already closed (an earlier leave, say): skip, not fail.
            return DoctorSeedReport(notes=[f"no locked consultation added: {error}"])
        uow.commit()
    return DoctorSeedReport(added=writer.added)

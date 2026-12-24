"""The patient portal's history for ``make seed`` (M10-P4, issue #106; local only).

The rebuilt patient portal shows a patient's visits, prescriptions, medicine plan, bills and
reminders. The plain seed has no patient login at all, so this adds, once:

- an invented clinic, *Gulmohar Family Clinic*, with one doctor, written through the clinic
  importer (``import_clinic``), so every record obeys the same domain rules as a real import;
- one patient, *Neha Kapoor*, with five past visits over six weeks, each prescribed and billed:
  paid in cash, by UPI, by cash and UPI together, by card, and one still due; the latest visit's
  medicines run this week, so the medicine plan has something for today;
- a follow-up date ahead and an upcoming appointment, so reminders and in-app notifications exist;
- her patient app login, ``patient@mediease.example`` with the seed's password, already verified
  and linked to her record.

Every name, email, registration and ``+9190000xxxxx`` number is invented (CLAUDE.md "No real
patient data outside production"). The clinic is skipped when its slug exists, so running
``make seed`` again adds nothing. ``seed.main`` runs this with the seed's own password,
``APP_ENV=local`` only.
"""

from __future__ import annotations

import tempfile
from dataclasses import dataclass
from pathlib import Path

from mediease_api.application.portal.patient_notifications import (
    APPOINTMENTS_LINK,
    linked_account,
    notify_patient,
    place_params,
    prescription_link,
)
from mediease_api.bootstrap import SeedDependencies
from mediease_api.delivery.cli import import_clinic
from mediease_api.delivery.cli.seed_ops import _write
from mediease_api.domain.appointments.status import AppointmentStatus
from mediease_api.domain.portal.notifications import PatientNotificationKind

SLUG = "gulmohar-family-clinic"
CLINIC_NAME = "Gulmohar Family Clinic"
PATIENT_EMAIL = "patient@mediease.example"
PATIENT_NAME = "Neha Kapoor"
PHONE = "+919000045"
DOCTOR = f"doctor@{SLUG}.example"
VISIT_FEE = 500


@dataclass(frozen=True)
class Visit:
    ref: str
    days_ago: int
    complaint: str
    diagnosis: str
    medicine: tuple[
        str, str, str, str, str, int, int
    ]  # name, form, dose, frequency, timing, days, qty
    follow_up_in: int | None  # days after the visit; None for no follow-up
    payments: tuple[tuple[str, int | None], ...]  # (mode, rupees or None for the balance)


# Oldest first. The bills are paid as the portal should show them: Cash, UPI, Cash + UPI, Card,
# and the latest one still due.
VISITS: tuple[Visit, ...] = (
    Visit(
        "V1",
        40,
        "Cough and cold",
        "Upper respiratory infection",
        ("Sample Syrup C", "Syrup", "10 ml", "1-0-1", "AFTER_FOOD", 5, 1),
        None,
        (("CASH", None),),
    ),
    Visit(
        "V2",
        28,
        "Headache",
        "Tension headache",
        ("Sample Tablet T", "Tablet", "1 tablet", "SOS", "AFTER_FOOD", 0, 4),
        7,
        (("UPI", None),),
    ),
    Visit(
        "V3",
        21,
        "Headache review",
        "Tension headache, improving",
        ("Sample Tablet T", "Tablet", "1 tablet", "SOS", "AFTER_FOOD", 0, 4),
        None,
        (("CASH", 200), ("UPI", None)),
    ),
    Visit(
        "V4",
        12,
        "Stomach ache",
        "Gastritis",
        ("Sample Capsule G", "Capsule", "1 capsule", "1-0-0", "BEFORE_FOOD", 7, 7),
        None,
        (("CARD", None),),
    ),
    Visit(
        "V5",
        2,
        "Fever",
        "Viral fever",
        ("Sample Tablet P", "Tablet", "1 tablet", "1-0-1", "AFTER_FOOD", 5, 10),
        10,
        (),
    ),
)


def _day(offset: int) -> str:
    """The importer's relative date: ``today-3``, ``today``, ``today+8``."""
    return "today" if offset == 0 else f"today{offset:+d}"


def build_folder(folder: Path) -> None:
    """The clinic as CSV files in the importer's format (docs/specs/clinic-import.md)."""
    _write(
        folder,
        "clinic.csv",
        (
            "name",
            "slug",
            "phone",
            "address_line",
            "city",
            "state",
            "pincode",
            "specialties",
            "booking_mode",
            "consultation_fee_rupees",
            "follow_up_fee_rupees",
        ),
        [
            (
                CLINIC_NAME,
                SLUG,
                f"{PHONE}000",
                "14 Sample Lane, Gomti Nagar",
                "Lucknow",
                "Uttar Pradesh",
                "226010",
                "General Medicine",
                "TOKENS",
                VISIT_FEE,
                300,
            )
        ],
    )
    _write(
        folder,
        "staff.csv",
        (
            "email",
            "full_name",
            "role",
            "phone",
            "practises",
            "qualification",
            "registration_number",
            "registration_council",
            "specialty",
            "languages",
        ),
        [
            (f"owner@{SLUG}.example", "Gulmohar Owner", "OWNER", f"{PHONE}001", "no", *[""] * 5),
            (
                DOCTOR,
                "Dr. Arjun Sample",
                "DOCTOR",
                f"{PHONE}002",
                "yes",
                "MBBS, MD",
                "SAMPLE-45-1001",
                "Sample State Medical Council",
                "General Medicine",
                "English;Hindi",
            ),
            (f"desk@{SLUG}.example", "Gulmohar Front Desk", "FRONT_DESK", f"{PHONE}003", *[""] * 6),
        ],
    )
    _write(
        folder,
        "schedules.csv",
        ("doctor_email", "weekday", "start", "end", "slot_minutes", "capacity"),
        [(DOCTOR, day, "09:00", "20:00", 10, 60) for day in import_clinic.WEEKDAYS],
    )
    _write(
        folder,
        "patients.csv",
        (
            "ref",
            "full_name",
            "phone",
            "sex",
            "date_of_birth",
            "age_years",
            "guardian_name",
            "language",
            "whatsapp_consent",
            "sms_consent",
        ),
        [("P1", PATIENT_NAME, f"{PHONE}100", "FEMALE", "", 34, "", "en", "yes", "no")],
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
            "diagnosis",
            "follow_up_date",
            "advice_diet",
            "advice_activity",
            "advice_return_if",
        ),
        [
            (
                v.ref,
                "P1",
                DOCTOR,
                f"today-{v.days_ago}",
                "10:00",
                v.complaint,
                v.diagnosis,
                "" if v.follow_up_in is None else _day(v.follow_up_in - v.days_ago),
                "Regular meals;Enough water",
                "Regular sleep",
                "High fever for 3 days",
            )
            for v in VISITS
        ],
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
            (
                v.ref,
                name,
                form,
                dose,
                freq,
                timing,
                days or "",
                "DAYS" if days else "UNTIL_REVIEW",
                qty,
            )
            for v in VISITS
            for (name, form, dose, freq, timing, days, qty) in [v.medicine]
        ],
    )
    _write(
        folder,
        "bill_lines.csv",
        ("visit_ref", "description", "amount_rupees", "service", "quantity"),
        [(v.ref, "Consultation", VISIT_FEE, "CONSULTATION", 1) for v in VISITS],
    )
    _write(
        folder,
        "payments.csv",
        ("visit_ref", "mode", "amount_rupees"),
        [
            (v.ref, mode, "" if rupees is None else rupees)
            for v in VISITS
            for mode, rupees in v.payments
        ],
    )
    _write(
        folder,
        "appointments.csv",
        ("patient_ref", "doctor_email", "date", "time", "reason"),
        [("P1", DOCTOR, "today+3", "", "Fever review")],
    )
    _write(folder, "portal_accounts.csv", ("email", "patient_ref"), [(PATIENT_EMAIL, "P1")])


def _notices(deps: SeedDependencies) -> int:
    """What her app would have told her, each at its own time (the importer sends no history,
    R6): every prescription ready, and the upcoming appointment confirmed."""
    written = 0
    with deps.uow as uow:
        clinic = uow.clinics.get_by_slug(SLUG)
        assert clinic is not None
        tenant = uow.tenant(clinic.id)
        (patient,) = tenant.patients.search_by_name_prefix(PATIENT_NAME, limit=1)
        account = linked_account(tenant, patient.id)
        assert account is not None
        for rx in tenant.prescriptions.list_issued_for_patient(patient.id, limit=20):
            assert rx.issued_at is not None
            written += notify_patient(
                uow,
                tenant,
                ids=deps.ids,
                account_id=account,
                kind=PatientNotificationKind.PRESCRIPTION_READY,
                event_key=f"prescription.ready:{rx.id}",
                entity=("prescription", rx.id),
                link=prescription_link(rx.id),
                params={"doctor_id": str(rx.doctor_id)},
                now=rx.issued_at,
            )
        for appointment in tenant.appointments.list_for_patient(patient.id, limit=20):
            if appointment.status is not AppointmentStatus.BOOKED:
                continue
            session = tenant.sessions.get(appointment.session_id)
            assert session is not None
            written += notify_patient(
                uow,
                tenant,
                ids=deps.ids,
                account_id=account,
                kind=PatientNotificationKind.APPOINTMENT_CONFIRMED,
                event_key=f"appointment.confirmed:{appointment.id}",
                entity=("appointment", appointment.id),
                link=APPOINTMENTS_LINK,
                params=place_params(appointment, session),
                now=deps.clock.now(),
            )
        uow.commit()
    return written


def seed_portal_history(deps: SeedDependencies, *, password: str) -> bool:
    """The patient's clinic through the importer, once; False when it is already there."""
    with deps.uow as uow:
        if uow.clinics.get_by_slug(SLUG) is not None:
            return False
    now = deps.clock.now()
    with tempfile.TemporaryDirectory(prefix="seed-portal-") as tmp:
        folder = Path(tmp)
        build_folder(folder)
        data = import_clinic.load(folder, now=now)
        import_clinic.write(deps, data, passwords=lambda: password, commit=True)
    _notices(deps)
    return True

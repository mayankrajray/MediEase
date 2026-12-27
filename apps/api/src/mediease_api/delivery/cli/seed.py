"""``make seed`` — synthetic demo data for trying the app locally (AGENTS.md §4).

Creates two active clinics and a platform ops user, all sharing one demo
password:

- ``sample-clinic``: an owner, a doctor (with a doctor profile) and a front desk;
  It also gets six synthetic patients, once (while it has none): a family of three sharing one
  phone, a child registered with a guardian, an adult known only by age, and a Hindi-speaking
  patient, so the patient screens can be tried by hand;
- every seeded doctor gets a weekly schedule, once (while they have none): Monday to Saturday
  10:00-13:00 with 15-minute slots and 12 tokens, so sessions can be tried in either mode (M3);
- one overdue follow-up, once (while Deepa Nair has none pending): a visit 10 days ago with a
  prescription whose follow-up date was 3 days ago, so the pending follow-ups page has a row
  (M5-P6);
- ``sample-clinic``'s front desk history (seed_desk.py, M10-P5a): 18 more patients, about six weeks
  of visits and bills, follow-ups due and ahead, today's queue and bookings ahead;
- the sample doctor's locked consultation (seed_doctor.py, M10-P5b): one more patient whose
  latest visit is written up in full, with a failed follow-up reminder and an addendum;
- `sample-clinic-two`: its own owner, plus the *same* doctor user as a second
  membership, so one person belongs to two clinics and the web app's clinic
  switcher can be tried (spec: "Same phone used by a doctor in two clinics");
- last month's MediEase invoice drafts (seed_invoices.py, M8-P5): a few priced WhatsApp messages
  in the usage ledger and the month's draft for ``sample-clinic`` and ``sample-clinic-two``;
- `sample-family-clinic` (M6a-P6): a practising owner (an owner with a linked doctor profile),
  a second doctor and a front desk, for the Owner / Doctor switch and *My Patients*.

Every name, email and ``+9190000000xx`` number is invented (CLAUDE.md "No real
patient data outside production").

Safe by construction:

- refuses to run unless ``APP_ENV=local``;
- idempotent per clinic: a clinic whose slug exists is left untouched, so a
  database seeded before the second clinic existed gains only the new one.

Run: ``make seed`` (or ``python -m mediease_api.delivery.cli.seed``).
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from mediease_api.adapters.db.engine import build_engine
from mediease_api.application.billing.fees import add_default_services
from mediease_api.bootstrap import (
    SeedDependencies,
    build_blob_storage,
    build_seed_dependencies,
)
from mediease_api.config.settings import AppEnv, load_settings
from mediease_api.delivery.cli.seed_desk import DeskSeedReport, seed_desk_history
from mediease_api.delivery.cli.seed_doctor import DoctorSeedReport, seed_doctor_history
from mediease_api.delivery.cli.seed_invoices import InvoiceSeedReport, seed_invoice_history
from mediease_api.delivery.cli.seed_ops import OpsSeedReport, seed_ops_history
from mediease_api.delivery.cli.seed_portal import PATIENT_EMAIL, seed_portal_history
from mediease_api.delivery.cli.seed_portal import SLUG as PORTAL_SLUG
from mediease_api.domain.appointments.appointment import Appointment
from mediease_api.domain.appointments.queue import transition
from mediease_api.domain.appointments.status import AppointmentStatus
from mediease_api.domain.billing.fees import ServiceKind
from mediease_api.domain.clinics.clinic import Clinic
from mediease_api.domain.clinics.doctor import Doctor
from mediease_api.domain.clinics.verification import VerificationSource
from mediease_api.domain.identity.membership import ClinicMembership, Role
from mediease_api.domain.identity.user import User
from mediease_api.domain.patients.patient import Language, Patient, Sex
from mediease_api.domain.prescriptions.prescription import Advice, Prescription, PrescriptionItem
from mediease_api.domain.scheduling.blocks import BlockShape, WeeklyBlock
from mediease_api.domain.scheduling.mode import BookingMode
from mediease_api.domain.scheduling.sessions import PlannedSession, Session
from mediease_api.domain.shared.email import EmailAddress
from mediease_api.domain.shared.phone import PhoneNumber
from mediease_api.domain.shared.time import local_date
from mediease_api.domain.subscriptions.subscription import Plan, Subscription
from mediease_api.domain.visits.visit import Visit, VisitStatus
from mediease_api.domain.visits.vitals import Vitals
from mediease_api.ports.unit_of_work import TenantRepositories, UnitOfWork

DEMO_SLUG = "sample-clinic"
SECOND_SLUG = "sample-clinic-two"
# Synthetic credentials for a local, synthetic database only.
DEFAULT_DEMO_PASSWORD = "MediEase-demo-2026"


@dataclass(frozen=True)
class _Person:
    email: str
    phone: str
    name: str
    role: Role | None = None  # None = platform ops
    # A doctor profile linked to this member: every DOCTOR, and a practising OWNER (M6a-P6).
    practises: bool = False
    registration: str | None = None  # defaults to the clinic's doctor registration


@dataclass(frozen=True)
class _ClinicSpec:
    slug: str
    name: str
    phone: str
    doctor_registration: str
    members: tuple[_Person, ...]


_DOCTOR = _Person(
    "doctor@sample-clinic.example", "+919000000002", "Dr. Sample Doctor", Role.DOCTOR, True
)
_OPS = _Person("ops@mediease.example", "+919000000009", "Sample Ops")
THIRD_SLUG = "sample-family-clinic"

_CLINICS: tuple[_ClinicSpec, ...] = (
    _ClinicSpec(
        DEMO_SLUG,
        "Sample Clinic",
        "+919000000000",
        "SAMPLE-0001",
        (
            _Person("owner@sample-clinic.example", "+919000000001", "Sample Owner", Role.OWNER),
            _DOCTOR,
            _Person(
                "desk@sample-clinic.example",
                "+919000000003",
                "Sample Front Desk",
                Role.FRONT_DESK,
            ),
        ),
    ),
    _ClinicSpec(
        SECOND_SLUG,
        "Sample Clinic Two",
        "+919000000010",
        "SAMPLE-0002",
        (
            _Person(
                "owner@sample-clinic-two.example",
                "+919000000011",
                "Second Clinic Owner",
                Role.OWNER,
            ),
            _DOCTOR,
        ),
    ),
    # M6a-P6 (decision 8A): a practising owner (an OWNER with a linked doctor profile, FR-ORG-03),
    # a second doctor and a front desk, so the Owner / Doctor switch and "only my patients and
    # sessions" can be tried (FR-UX-06).
    _ClinicSpec(
        THIRD_SLUG,
        "Sample Family Clinic",
        "+919000000020",
        "SAMPLE-0003",
        (
            _Person(
                "owner@sample-family-clinic.example",
                "+919000000021",
                "Dr. Family Owner",
                Role.OWNER,
                practises=True,
            ),
            _Person(
                "doctor@sample-family-clinic.example",
                "+919000000022",
                "Dr. Family Colleague",
                Role.DOCTOR,
                practises=True,
                registration="SAMPLE-0004",
            ),
            _Person(
                "desk@sample-family-clinic.example",
                "+919000000023",
                "Family Front Desk",
                Role.FRONT_DESK,
            ),
        ),
    ),
)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--password", default=DEFAULT_DEMO_PASSWORD, help="demo password")
    parser.add_argument(
        "--without-ops-history",
        action="store_true",
        help="skip the ops console's clinics, messages and applications (seed_ops.py)",
    )
    parser.add_argument(
        "--without-portal-history",
        action="store_true",
        help="skip the patient portal's clinic and linked patient login (seed_portal.py)",
    )
    parser.add_argument(
        "--without-desk-history",
        action="store_true",
        help="skip sample-clinic's visits, bills and today's queue (seed_desk.py)",
    )
    parser.add_argument(
        "--without-doctor-history",
        action="store_true",
        help="skip the sample doctor's locked consultation (seed_doctor.py)",
    )
    parser.add_argument(
        "--without-invoices",
        action="store_true",
        help="skip last month's usage and invoice drafts (seed_invoices.py)",
    )
    args = parser.parse_args(argv)

    settings = load_settings()
    if settings.APP_ENV is not AppEnv.LOCAL:
        print(f"seed: refused — APP_ENV is {settings.APP_ENV.value}, not local", file=sys.stderr)
        return 2

    deps = build_seed_dependencies(settings)
    password_hash = deps.hasher.hash(args.password)
    created: list[_ClinicSpec] = []
    patients_added = 0
    schedules_added = 0
    overdue_added = 0
    with deps.uow as uow:
        users: dict[str, User] = {}
        _ensure_user(deps, uow, users, _OPS, password_hash)
        for spec in _CLINICS:
            if uow.clinics.get_by_slug(spec.slug) is not None:
                print(f"seed: '{spec.slug}' already exists; nothing to do")
                continue
            _create_clinic(deps, uow, users, spec, password_hash)
            created.append(spec)
        verified = _verify_and_list_demo_clinics(deps, uow, users[_OPS.email])
        _price_demo_clinics(deps, uow)
        patients_added = _seed_patients(deps, uow, users)
        schedules_added = _seed_schedules(deps, uow)
        overdue_added = _seed_overdue_follow_up(deps, uow)
        uow.commit()

    # M10-P2c (issue #102): the ops console's history (seed_ops.py), once each.
    ops_report = (
        OpsSeedReport(clinics=(), messages=0, applications=0)
        if args.without_ops_history
        else seed_ops_history(
            deps,
            engine=build_engine(settings),
            storage=build_blob_storage(settings),
            ops=users[_OPS.email],
            password=args.password,
        )
    )

    # M10-P4 (issue #106): a linked patient login with visits, bills and reminders (seed_portal.py).
    portal_added = not args.without_portal_history and seed_portal_history(
        deps, password=args.password
    )

    # M10-P5a (issue #108): sample-clinic's visits, bills, follow-ups and today's queue.
    desk_report = DeskSeedReport() if args.without_desk_history else seed_desk_history(deps)

    # M10-P5b (issue #110): the sample doctor's locked consultation.
    doctor_report = DoctorSeedReport() if args.without_doctor_history else seed_doctor_history(deps)

    # M8-P5 (issue #122): last month's usage and invoice drafts for the two sample clinics.
    invoice_report = (
        InvoiceSeedReport()
        if args.without_invoices
        else seed_invoice_history(deps, engine=build_engine(settings))
    )

    for spec in created:
        emails = ", ".join(person.email for person in spec.members)
        print(f"seed: created '{spec.slug}' with users: {emails}")
    if verified:
        print(f"seed: verified and listed {verified} demo clinics (M6c: public page, directory)")
    if patients_added:
        print(f"seed: added {patients_added} synthetic patients to '{DEMO_SLUG}'")
    if schedules_added:
        print(f"seed: gave {schedules_added} doctors a Monday-Saturday 10:00-13:00 schedule")
    if overdue_added:
        print("seed: added one overdue follow-up (issued 10 days ago, due 3 days ago)")
    for slug in ops_report.clinics:
        print(f"seed: imported '{slug}' with up to 12 weeks of history (ops console)")
    if ops_report.messages:
        print(f"seed: added {ops_report.messages} WhatsApp messages (not sent, or priced)")
    if ops_report.applications:
        print(f"seed: added {ops_report.applications} clinic applications (each queue)")
    if portal_added:
        print(f"seed: imported '{PORTAL_SLUG}' with patient login {PATIENT_EMAIL} (patient app)")
    if desk_report.history:
        print(f"seed: added about six weeks of visits and bills to '{DEMO_SLUG}' (front desk)")
    if desk_report.counts.get("today's queue"):
        queue = desk_report.counts["today's queue"]
        print(f"seed: put {queue} patients in today's queue at '{DEMO_SLUG}'")
    if doctor_report.added:
        print(f"seed: added a locked consultation for the doctor at '{DEMO_SLUG}'")
    if invoice_report.messages:
        print(f"seed: added {invoice_report.messages} priced WhatsApp messages last month")
    for drafted in invoice_report.drafted:
        print(f"seed: drafted the MediEase invoice for {drafted} (ops billing)")
    for note in (*desk_report.notes, *doctor_report.notes):
        print(f"seed: note: {note}")
    if created:
        print(f"seed: ops user: {_OPS.email}")
        print("seed: sign in with any of them and the demo password (see docs/RUNBOOK.md §1)")
    return 0


def _ensure_user(
    deps: SeedDependencies,
    uow: UnitOfWork,
    users: dict[str, User],
    person: _Person,
    password_hash: str,
) -> User:
    """The user with this email: already seeded, created earlier in this run, or new."""
    if person.email in users:
        return users[person.email]
    user = uow.users.get_by_email(EmailAddress.parse(person.email))
    if user is None:
        user = User.create(
            id=deps.ids.new_id(),
            full_name=person.name,
            email=EmailAddress.parse(person.email),
            phone=PhoneNumber.parse(person.phone),
            is_platform_ops=person.role is None,
            password_hash=password_hash,
            now=deps.clock.now(),
        )
        uow.users.add(user)
    users[person.email] = user
    return user


def _create_clinic(
    deps: SeedDependencies,
    uow: UnitOfWork,
    users: dict[str, User],
    spec: _ClinicSpec,
    password_hash: str,
) -> None:
    now = deps.clock.now()
    clinic = Clinic.create(
        id=deps.ids.new_id(),
        name=spec.name,
        slug=spec.slug,
        now=now,
        phone=PhoneNumber.parse(spec.phone),
        city="Sample City",
        pincode="560001",
        specialties=("General Medicine",),
    )
    uow.clinics.add(clinic)
    staff = uow.tenant(clinic.id)
    # M6d-P1 (R2): the clinic's starting services, priced in _verify_and_list_demo_clinics.
    add_default_services(staff, clinic.id, deps.ids, now)
    # M6d-P7: the demo clinics are on Clinic Plus (the family clinic has two doctors and three
    # people), with the trial running from the seed.
    uow.subscriptions.add(
        Subscription.start(clinic_id=clinic.id, plan=Plan.PLUS, now=now).start_trial(now)
    )

    for person in spec.members:
        assert person.role is not None  # ops users belong to no clinic
        user = _ensure_user(deps, uow, users, person, password_hash)
        membership = ClinicMembership.invite(
            id=deps.ids.new_id(), clinic_id=clinic.id, user_id=user.id, role=person.role, now=now
        )
        membership.activate(now=now)
        staff.memberships.add(membership)
        if person.practises:
            staff.doctors.add(
                Doctor.create(
                    id=deps.ids.new_id(),
                    clinic_id=clinic.id,
                    user_id=user.id,
                    display_name=person.name,
                    qualification="MBBS",
                    registration_number=person.registration or spec.doctor_registration,
                    registration_council="Sample State Medical Council",
                    now=now,
                )
            )

    clinic.activate(active_owner_count=staff.memberships.count_active_owners(), now=now)
    uow.clinics.update(clinic)


def _verify_and_list_demo_clinics(deps: SeedDependencies, uow: UnitOfWork, ops: User) -> int:
    """M6c-P3, P4: the demo clinics are verified by the seeded ops user (as a reviewer's check of
    an ops-created clinic, FR-ONB-06), their doctors verified and visible, and the clinics given
    an address and listed, so the public page and the directory have something to show. Runs on
    every seed, for clinics seeded before M6c too."""
    now = deps.clock.now()
    count = 0
    for spec in _CLINICS:
        clinic = uow.clinics.get_by_slug(spec.slug)
        if clinic is None or clinic.is_verified:
            continue
        doctors = uow.tenant(clinic.id).doctors
        for doctor in doctors.list():
            doctor.verify(by=ops.id, source=VerificationSource.OPS_CHECK, now=now)
            doctor.set_visible(True, now=now)
            doctor.set_profile(languages=("English", "Hindi"), show_fee=True, now=now)
            doctors.update(doctor)
        if clinic.address_line is None:
            clinic.update_details(now=now, address_line="12 MG Road", state="Karnataka")
        clinic.verify(by=ops.id, source=VerificationSource.OPS_CHECK, now=now)
        clinic.set_listed(True, now=now)
        uow.clinics.update(clinic)
        count += 1
    return count


# M6d-P1: the demo fee schedule (₹500 a consultation, ₹300 a follow-up).
_DEMO_PRICES = {ServiceKind.CONSULTATION: 50_000, ServiceKind.FOLLOW_UP: 30_000}


def _price_demo_clinics(deps: SeedDependencies, uow: UnitOfWork) -> None:
    """Every demo clinic gets the demo prices where its service has none yet."""
    now = deps.clock.now()
    for spec in _CLINICS:
        clinic = uow.clinics.get_by_slug(spec.slug)
        if clinic is not None:
            _price_services(uow.tenant(clinic.id), now)


def _price_services(staff: TenantRepositories, now: datetime) -> None:
    for service in staff.fees.list_services():
        price = _DEMO_PRICES.get(service.kind)
        if price is not None and service.default_price_paise is None:
            service.change(now=now, default_price_paise=price)
            staff.fees.update_service(service)


@dataclass(frozen=True)
class _PatientSpec:
    full_name: str
    phone: str
    sex: Sex
    born: date | None = None
    years_old: int | None = None  # the age in years when the birth date is unknown
    child_of_years: int | None = None  # a child this many years old (born relative to today)
    guardian: str | None = None
    language: Language = Language.EN


_PATIENTS: tuple[_PatientSpec, ...] = (
    _PatientSpec("Asha Rao", "+919000000101", Sex.FEMALE, born=date(1990, 5, 17)),
    _PatientSpec("Arun Rao", "+919000000101", Sex.MALE, born=date(1988, 2, 11)),
    _PatientSpec("Meera Rao", "+919000000101", Sex.FEMALE, child_of_years=6, guardian="Asha Rao"),
    _PatientSpec("Bina Shah", "+919000000102", Sex.FEMALE, years_old=47),
    _PatientSpec(
        "Chetan Verma", "+919000000103", Sex.MALE, born=date(1975, 9, 3), language=Language.HI
    ),
    _PatientSpec("Deepa Nair", "+919000000104", Sex.FEMALE, born=date(2001, 12, 25)),
)


def _seed_patients(deps: SeedDependencies, uow: UnitOfWork, users: dict[str, User]) -> int:
    """Synthetic patients for the demo clinic, once: only while it has none."""
    clinic = uow.clinics.get_by_slug(DEMO_SLUG)
    owner = users.get(_CLINICS[0].members[0].email) or uow.users.get_by_email(
        EmailAddress.parse(_CLINICS[0].members[0].email)
    )
    if clinic is None or owner is None:
        return 0
    patients = uow.tenant(clinic.id).patients
    if patients.count() > 0:
        return 0

    clinic = uow.clinics.get(clinic.id, for_update=True) or clinic  # the counter, under its lock
    now = deps.clock.now()
    today = local_date(now, clinic.timezone)
    for spec in _PATIENTS:
        born = spec.born
        if spec.child_of_years is not None:
            born = today - timedelta(days=spec.child_of_years * 365 + 60)
        patients.add(
            Patient.create(
                id=deps.ids.new_id(),
                clinic_id=clinic.id,
                code=clinic.allocate_patient_code(now=now),
                full_name=spec.full_name,
                phone=PhoneNumber.parse(spec.phone),
                sex=spec.sex,
                registered_on=today,
                created_by=owner.id,
                now=now,
                date_of_birth=born,
                age_years=spec.years_old,
                guardian_name=spec.guardian,
                language=spec.language,
            )
        )
    uow.clinics.update(clinic)
    return len(_PATIENTS)


# Monday to Saturday mornings; both values present, so the clinic may switch modes (R19). 40 tokens
# (12 slots in slot mode): the browser journeys book walk-ins into the session running now, and a
# run inside 10:00-13:00 must not fill it (an extra session cannot overlap it, SCH_OVERLAP).
_SEED_BLOCK = BlockShape(time(10), time(13), slot_minutes=15, capacity=40)


def _seed_schedules(deps: SeedDependencies, uow: UnitOfWork) -> int:
    """A weekly schedule for each seeded doctor who has none yet (M3-P1)."""
    now = deps.clock.now()
    added = 0
    for spec in _CLINICS:
        clinic = uow.clinics.get_by_slug(spec.slug)
        if clinic is None:
            continue
        staff = uow.tenant(clinic.id)
        today = local_date(now, clinic.timezone)
        for doctor in staff.doctors.list():
            if staff.schedules.list_for_doctor(doctor.id, valid_since=today):
                continue
            for weekday in range(6):
                staff.schedules.add(
                    WeeklyBlock.create(
                        id=deps.ids.new_id(),
                        clinic_id=clinic.id,
                        doctor_id=doctor.id,
                        weekday=weekday,
                        shape=_SEED_BLOCK,
                        mode=clinic.booking_mode,
                        valid_from=today,
                        now=now,
                    )
                )
            added += 1
    return added


# M5-P6 (decision 7A): one overdue follow-up, so the pending follow-ups page has a row. A follow-up
# date must be after the day it is issued, so the visit and prescription are written as of an
# earlier day, outside the seeded schedule's hours.
_OVERDUE_PHONE = "+919000000104"  # Deepa Nair
_OVERDUE_VISIT_DAYS_AGO = 10
_OVERDUE_FOLLOW_UP_AFTER = 7


def _seed_overdue_follow_up(deps: SeedDependencies, uow: UnitOfWork) -> int:
    """An issued prescription 10 days ago, its follow-up 3 days ago; once (while hers is due)."""
    clinic = uow.clinics.get_by_slug(DEMO_SLUG)
    if clinic is None:
        return 0
    staff = uow.tenant(clinic.id)
    now = deps.clock.now()
    today = local_date(now, clinic.timezone)
    patient = next(
        iter(staff.patients.find_by_phone(PhoneNumber.parse(_OVERDUE_PHONE), limit=1)), None
    )
    # Hers only: the front desk history (seed_desk.py) has follow-ups due of its own.
    pending = staff.reminders.pending_follow_ups(
        today=today, timezone=clinic.timezone, limit=200, offset=0
    )
    if patient is None or any(p.patient_id == patient.id for p in pending):
        return 0
    doctor = next((d for d in staff.doctors.list() if d.user_id is not None), None)
    if doctor is None or doctor.user_id is None:
        return 0
    day = today - timedelta(days=_OVERDUE_VISIT_DAYS_AGO)
    starts = datetime.combine(day, time(7), tzinfo=ZoneInfo(clinic.timezone)).astimezone(UTC)
    plan = PlannedSession(
        doctor.id, day, starts, starts + timedelta(hours=1), BookingMode.TOKENS, None, 5
    )
    session = Session.from_plan(plan, id=deps.ids.new_id(), clinic_id=clinic.id, now=starts)
    staff.sessions.add_missing([session])
    appointment = Appointment.book(
        session, id=deps.ids.new_id(), patient_id=patient.id, active=[], now=starts
    )
    # Seen and done that day, so the no-show sweep leaves it alone.
    for step, (seen, to) in enumerate(
        (
            (AppointmentStatus.BOOKED, AppointmentStatus.ARRIVED),
            (AppointmentStatus.ARRIVED, AppointmentStatus.IN_CONSULTATION),
            (AppointmentStatus.IN_CONSULTATION, AppointmentStatus.COMPLETED),
        )
    ):
        transition(
            appointment,
            session,
            seen=seen,
            to=to,
            now=starts + timedelta(minutes=5 * step),
            today=day,
        )
    staff.sessions.update(session)
    staff.appointments.add(appointment)
    visit = Visit(
        id=deps.ids.new_id(),
        clinic_id=clinic.id,
        patient_id=patient.id,
        doctor_id=doctor.id,
        appointment_id=appointment.id,
        status=VisitStatus.OPEN,
        chief_complaint="Sample review",
        findings=None,
        diagnosis="Sample condition",
        notes=None,
        vitals=Vitals.empty(),
        revision=1,
        started_at=starts,
        completed_at=None,
        locked_at=None,
        created_by=doctor.user_id,
        created_at=starts,
        updated_at=starts,
    )
    staff.visits.add(visit)
    visit.complete(starts + timedelta(minutes=10))
    staff.visits.update(visit)
    staff.appointments.update(appointment)
    rx = Prescription.first_draft(
        visit, id=deps.ids.new_id(), created_by=doctor.user_id, now=starts
    )
    rx.replace_body(
        items=[
            PrescriptionItem.create(id=deps.ids.new_id(), position=1, medicine_name="Sample Tablet")
        ],
        advice=Advice(),
        follow_up_date=day + timedelta(days=_OVERDUE_FOLLOW_UP_AFTER),
        seen_revision=1,
        today=day,
        now=starts,
    )
    staff.prescriptions.add(rx)
    rx.issue(
        doctor=doctor,
        clinic=clinic,
        language=patient.language,
        may_message=False,
        seen_revision=2,
        today=day,
        now=starts,
    )
    staff.prescriptions.update(rx)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())

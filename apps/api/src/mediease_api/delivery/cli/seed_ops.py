"""Ops console history for ``make seed`` (M10-P2c, issue #102; local only).

The rebuilt ops console shows clinics week by week: KPIs, sparklines, a 12-week chart, plan and
status, WhatsApp delivery and the application queues. The plain seed has none of that history, so
this adds, once each:

- four invented clinics with up to twelve weeks of visits, prescriptions and bills, written through
  the clinic importer (``import_clinic``), so every record obeys the same domain rules as a real
  import; each on its own plan, and one of them suspended (audited, by the ops user);
- messages held back because messaging is switched off, and delivered, priced WhatsApp messages
  this month (the ops messaging costs);
- three clinic applications: one waiting, one under review and one decided.

Every name, email, registration and ``+9190000xxxxx`` number is invented (CLAUDE.md "No real
patient data outside production"). Each clinic is skipped when its slug exists, and each extra
when it is already there, so running ``make seed`` again adds nothing. ``seed.main`` runs this
last, with the seed's own password, ``APP_ENV=local`` only.
"""

from __future__ import annotations

import csv
import tempfile
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo

from sqlalchemy import Engine, text

from mediease_api.application.context import Actor, RequestInfo
from mediease_api.application.ops.suspension import SuspendClinic
from mediease_api.application.subscriptions.plans import SetPlan
from mediease_api.bootstrap import SeedDependencies
from mediease_api.delivery.cli import import_clinic
from mediease_api.domain.audit.event import ActorType
from mediease_api.domain.clinics.clinic import ClinicStatus, SuspendReason
from mediease_api.domain.identity.user import User
from mediease_api.domain.messaging.errors import MSG_CHANNEL_DISABLED
from mediease_api.domain.onboarding.application import (
    ApplicationInput,
    ApplicationKind,
    ClinicApplication,
    DoctorInput,
    RejectReason,
    validate,
)
from mediease_api.domain.onboarding.certificate import Certificate
from mediease_api.domain.subscriptions.subscription import Plan
from mediease_api.ports.storage import BlobStoragePort

# Visits per clinic-local week, oldest first; the last is the current, partial week.
WEEKS = 12
VISIT_FEE = 500
PATIENTS = 36


@dataclass(frozen=True)
class OpsClinic:
    name: str
    slug: str
    city: str
    state: str
    pincode: str
    code: str  # two digits for its invented phone numbers and logins
    plan: Plan
    weekly: tuple[int, ...]
    suspend: bool = False
    not_sent: tuple[int, ...] = ()  # days ago, one held-back message each
    delivered: int = 0  # priced WhatsApp messages delivered this month


OPS_CLINICS: tuple[OpsClinic, ...] = (
    OpsClinic(
        "Sunrise Care Clinic",
        "sunrise-care-clinic",
        "Gurugram",
        "Haryana",
        "122001",
        "41",
        Plan.PLUS,
        (0, 0, 4, 8, 12, 15, 18, 20, 22, 25, 30, 12),
        not_sent=(1, 2, 2, 4, 9, 12, 16, 20),
        delivered=18,
    ),
    OpsClinic(
        "Neem Tree Clinic",
        "neem-tree-clinic",
        "Jaipur",
        "Rajasthan",
        "302001",
        "42",
        Plan.CLINIC,
        (10, 12, 11, 14, 13, 15, 16, 14, 17, 18, 19, 8),
        not_sent=(1, 3, 6, 11, 18),
        delivered=9,
    ),
    OpsClinic(
        "Lotus Family Clinic",
        "lotus-family-clinic",
        "Indore",
        "Madhya Pradesh",
        "452001",
        "43",
        Plan.SOLO,
        (0, 0, 0, 0, 0, 0, 0, 0, 0, 6, 26, 10),
        not_sent=(2, 5),
    ),
    OpsClinic(
        "Riverbend Health Clinic",
        "riverbend-health-clinic",
        "Kochi",
        "Kerala",
        "682001",
        "44",
        Plan.CLINIC,
        (8, 6, 5, 4, 3, 2, 0, 0, 0, 0, 0, 0),
        suspend=True,
    ),
)

_FIRST = (
    "Aarav",
    "Diya",
    "Kabir",
    "Ishita",
    "Rohan",
    "Meera",
    "Vivaan",
    "Anaya",
    "Arjun",
    "Sara",
    "Reyansh",
    "Kiara",
)
_LAST = ("Sharma", "Iyer", "Khan", "Das", "Nair", "Joshi", "Bose", "Gill", "Rao")
_COMPLAINTS = (
    ("Fever for two days", "Viral fever"),
    ("Cough and cold", "Upper respiratory infection"),
    ("Blood pressure review", "Hypertension review"),
    ("Stomach ache", "Gastritis"),
    ("Headache", "Tension headache"),
    ("Sugar review", "Diabetes review"),
)


def _write(
    folder: Path, name: str, header: Sequence[str], rows: Iterable[Sequence[object]]
) -> None:
    with (folder / name).open("w", newline="", encoding="utf-8") as handle:
        out = csv.writer(handle)
        out.writerow(header)
        out.writerows(rows)


def _days_ago(weekly: Sequence[int], today_weekday: int) -> list[int]:
    """One entry per visit: how many days ago it was, spread over each week's days.

    Weeks run Monday to Sunday; the current week only has the days before today."""
    days: list[int] = []
    monday_ago = today_weekday  # days since this week's Monday
    for index, count in enumerate(weekly):
        weeks_back = len(weekly) - 1 - index
        first = monday_ago + 7 * weeks_back  # days ago of that week's Monday
        span = [first - d for d in range(7) if first - d >= 1]  # past days only
        if not span or count == 0:
            continue
        days.extend(span[i % len(span)] for i in range(count))
    return days


def build_folder(clinic: OpsClinic, folder: Path, today_weekday: int) -> None:
    """The clinic as CSV files in the importer's format (docs/specs/clinic-import.md)."""
    owner = f"owner@{clinic.slug}.example"
    doctor = f"doctor@{clinic.slug}.example"
    desk = f"desk@{clinic.slug}.example"
    phone = f"+9190000{clinic.code}"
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
                clinic.name,
                clinic.slug,
                f"{phone}000",
                "1 Sample Road",
                clinic.city,
                clinic.state,
                clinic.pincode,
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
            (owner, f"{clinic.city} Owner", "OWNER", f"{phone}001", "no", "", "", "", "", ""),
            (
                doctor,
                f"Dr. {clinic.city} Physician",
                "DOCTOR",
                f"{phone}002",
                "yes",
                "MBBS, MD",
                f"SAMPLE-{clinic.code}-1001",
                "Sample State Medical Council",
                "General Medicine",
                "English;Hindi",
            ),
        ]
        # The Solo plan allows two logins: its clinic has no front desk.
        + (
            []
            if clinic.plan is Plan.SOLO
            else [(desk, f"{clinic.city} Front Desk", "FRONT_DESK", f"{phone}003", *[""] * 6)]
        ),
    )
    _write(
        folder,
        "schedules.csv",
        ("doctor_email", "weekday", "start", "end", "slot_minutes", "capacity"),
        [(doctor, day, "09:00", "20:00", 10, 60) for day in import_clinic.WEEKDAYS],
    )
    patients = [
        (
            f"P{n:02d}",
            f"{_FIRST[n % len(_FIRST)]} {_LAST[n % len(_LAST)]}",
            f"{phone}{100 + n}",
            "FEMALE" if n % 2 else "MALE",
            "",
            18 + (n * 7) % 60,
            "",
            "hi" if n % 3 == 0 else "en",
            "yes",
            "no",
        )
        for n in range(1, PATIENTS + 1)
    ]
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
        patients,
    )
    visits, items, lines, payments = [], [], [], []
    per_day: dict[int, int] = {}
    for n, ago in enumerate(_days_ago(clinic.weekly, today_weekday), start=1):
        slot = per_day.get(ago, 0)
        per_day[ago] = slot + 1
        clock = f"{9 + slot // 6:02d}:{(slot % 6) * 10:02d}"
        complaint, diagnosis = _COMPLAINTS[n % len(_COMPLAINTS)]
        ref = f"V{n:03d}"
        visits.append(
            (ref, f"P{(n % PATIENTS) + 1:02d}", doctor, f"today-{ago}", clock, complaint, diagnosis)
        )
        if n % 9:  # most visits are prescribed
            items.append(
                (ref, "Sample Tablet A", "Tablet", "1 tablet", "1-0-1", "AFTER_FOOD", 3, 6)
            )
        lines.append((ref, "Consultation", VISIT_FEE, "CONSULTATION", 1))
        if n % 7:  # a few bills stay unpaid
            payments.append((ref, "UPI" if n % 2 else "CASH"))
    _write(
        folder,
        "visits.csv",
        ("ref", "patient_ref", "doctor_email", "date", "time", "chief_complaint", "diagnosis"),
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
            "quantity",
        ),
        items,
    )
    _write(
        folder,
        "bill_lines.csv",
        ("visit_ref", "description", "amount_rupees", "service", "quantity"),
        lines,
    )
    _write(folder, "payments.csv", ("visit_ref", "mode"), payments)
    _write(
        folder,
        "appointments.csv",
        ("patient_ref", "doctor_email", "date", "time", "reason"),
        [] if clinic.suspend else [("P03", doctor, "today+1", "10:00", "Review")],
    )


def _import(deps: SeedDependencies, clinic: OpsClinic, password: str) -> bool:
    """The clinic through the importer; False when it already exists."""
    with deps.uow as uow:
        if uow.clinics.get_by_slug(clinic.slug) is not None:
            return False
    now = deps.clock.now()
    with tempfile.TemporaryDirectory(prefix="seed-ops-") as tmp:
        folder = Path(tmp)
        build_folder(clinic, folder, now.astimezone(_tz()).weekday())
        data = import_clinic.load(folder, now=now)
        import_clinic.write(deps, data, passwords=lambda: password, commit=True)
    return True


def _tz() -> ZoneInfo:
    return ZoneInfo(import_clinic.TIMEZONE)


def _clinic_ids(deps: SeedDependencies) -> dict[str, tuple[UUID, ClinicStatus]]:
    found: dict[str, tuple[UUID, ClinicStatus]] = {}
    with deps.uow as uow:
        for clinic in OPS_CLINICS:
            row = uow.clinics.get_by_slug(clinic.slug)
            if row is not None:
                found[clinic.slug] = (row.id, row.status)
    return found


def _plans_and_suspension(deps: SeedDependencies, ops: User, created: set[str]) -> None:
    actor = Actor(user_id=ops.id, actor_type=ActorType.OPS, info=RequestInfo())
    ids = _clinic_ids(deps)
    for clinic in OPS_CLINICS:
        if clinic.slug not in created or clinic.slug not in ids:
            continue
        clinic_id, status = ids[clinic.slug]
        SetPlan(uow=deps.uow, clock=deps.clock, ids=deps.ids).execute(actor, clinic_id, clinic.plan)
        if clinic.suspend and status is ClinicStatus.ACTIVE:
            SuspendClinic(uow=deps.uow, clock=deps.clock, ids=deps.ids).execute(
                actor, clinic_id, SuspendReason.CLINIC_REQUEST, None
            )


_MESSAGE = text(
    """
    INSERT INTO messages (id, clinic_id, patient_id, source_type, source_id, channel, provider,
                          template_key, template_version, language, variables,
                          to_phone_encrypted, idempotency_key, status, error_code, failed_at,
                          provider_message_id, sent_at, delivered_at, cost_millipaise,
                          created_at, updated_at)
    SELECT gen_random_uuid(), c.id, p.id, 'APPOINTMENT', gen_random_uuid(), 'WHATSAPP',
           CASE WHEN :delivered THEN 'whatsapp' ELSE 'disabled' END,
           'booking_confirmation', 1, 'en', '{}'::jsonb, 'seed-not-a-phone', :key,
           CASE WHEN :delivered THEN 'DELIVERED' ELSE 'FAILED' END,
           CASE WHEN :delivered THEN NULL ELSE :code END,
           CASE WHEN :delivered THEN NULL ELSE :at END,
           CASE WHEN :delivered THEN :key END,
           CASE WHEN :delivered THEN :at END,
           CASE WHEN :delivered THEN :at END,
           CASE WHEN :delivered THEN 11500 END,
           :at, :at
    FROM clinics c JOIN patients p ON p.clinic_id = c.id
    WHERE c.slug = :slug
    ORDER BY p.created_at
    LIMIT 1
    ON CONFLICT (idempotency_key) DO NOTHING
    """
)


def _messages(engine: Engine, now: datetime) -> int:
    """Held-back and delivered WhatsApp messages; the idempotency key makes a rerun add none."""
    month_start = now.astimezone(_tz()).replace(day=1, hour=10, minute=0, second=0, microsecond=0)
    added = 0
    with engine.begin() as conn:
        for clinic in OPS_CLINICS:
            for n, days in enumerate(clinic.not_sent):
                added += conn.execute(
                    _MESSAGE,
                    {
                        "slug": clinic.slug,
                        "key": f"seed-ops:{clinic.slug}:not-sent:{n}",
                        "delivered": False,
                        "code": MSG_CHANNEL_DISABLED,
                        "at": now - timedelta(days=days),
                    },
                ).rowcount
            for n in range(clinic.delivered):
                at = min(month_start + timedelta(hours=7 * n), now - timedelta(minutes=5))
                added += conn.execute(
                    _MESSAGE,
                    {
                        "slug": clinic.slug,
                        "key": f"seed-ops:{clinic.slug}:delivered:{n}",
                        "delivered": True,
                        "code": None,
                        "at": at,
                    },
                ).rowcount
    return added


PDF = b"%PDF-1.4\n% invented certificate for the local seed\n"


def _application(n: int, name: str, city: str, state: str, pincode: str) -> ApplicationInput:
    return ApplicationInput(
        kind=ApplicationKind.SOLO_DOCTOR,
        clinic_name=name,
        address_line="2 Sample Street",
        city=city,
        state=state,
        pincode=pincode,
        clinic_phone=f"90000045{n:02d}",
        specialties=("General Medicine",),
        owner_name=f"Applicant {n}",
        owner_phone=f"90000046{n:02d}",
        owner_email=f"applicant{n}@seed-applications.example",
        owner_practises=True,
        doctors=(
            DoctorInput(
                name=f"Dr. Applicant {n}",
                qualification="MBBS",
                council="Maharashtra Medical Council",
                registration_number=f"SEED-{n:04d}",
                is_owner=True,
            ),
        ),
    )


_APPLICATIONS = (
    ("Banyan Corner Clinic", "Pune", "Maharashtra", "411001", "waiting"),
    ("Tulsi Health Point", "Nagpur", "Maharashtra", "440001", "review"),
    ("Coral Wellness Clinic", "Nashik", "Maharashtra", "422001", "decided"),
)


def _applications(deps: SeedDependencies, ops: User, storage: BlobStoragePort) -> int:
    added = 0
    epoch = datetime(2000, 1, 1, tzinfo=deps.clock.now().tzinfo)
    for n, (name, city, state, pincode, queue) in enumerate(_APPLICATIONS, start=1):
        data = validate(_application(n, name, city, state, pincode))
        now = deps.clock.now() - timedelta(days=4 - n)
        with deps.uow as uow:
            if uow.applications.count_by_email_since(data.owner_email, epoch) > 0:
                continue
            application_id = deps.ids.new_id()
            certificate = Certificate.of(application_id, 1, PDF)
            storage.put(certificate.key, PDF, content_type=certificate.content_type)
            application = ClinicApplication.submit(
                id=application_id,
                reference=uow.applications.next_reference(now.year),
                application=data,
                certificates={1: certificate},
                doctor_ids=(deps.ids.new_id(),),
                now=now,
                ip_hash=None,
            )
            application = application.with_confirm_digest("seed", now=now).confirm(
                now=now + timedelta(minutes=5)
            )
            # ``add`` stores a new application; review and decision go through ``update``.
            uow.applications.add(application)
            uow.commit()
            if queue in ("review", "decided"):
                application = application.start_review(
                    reviewer_id=ops.id, now=now + timedelta(hours=2)
                )
            if queue == "decided":
                application = application.reject(
                    reviewer_id=ops.id,
                    reason=RejectReason.REGISTRATION_NOT_FOUND,
                    message=None,
                    now=now + timedelta(hours=3),
                )
            if queue != "waiting":
                uow.applications.update(application)
            uow.commit()
            added += 1
    return added


@dataclass(frozen=True)
class OpsSeedReport:
    clinics: tuple[str, ...]
    messages: int
    applications: int


def seed_ops_history(
    deps: SeedDependencies,
    *,
    engine: Engine,
    storage: BlobStoragePort,
    ops: User,
    password: str,
) -> OpsSeedReport:
    created = {c.slug for c in OPS_CLINICS if _import(deps, c, password)}
    _plans_and_suspension(deps, ops, created)
    messages = _messages(engine, deps.clock.now())
    applications = _applications(deps, ops, storage)
    return OpsSeedReport(
        clinics=tuple(c.slug for c in OPS_CLINICS if c.slug in created),
        messages=messages,
        applications=applications,
    )

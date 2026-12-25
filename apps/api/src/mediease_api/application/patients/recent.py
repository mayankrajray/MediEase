"""*Patients*: who each doctor saw recently (M10-P5a).

The front desk's Patients screen opens on the patients with a visit in the last ``days`` days
(1-30, a week by default), grouped by the doctor who saw them, at most 50 per doctor, latest visit
first. Anyone seen longer ago is found with the lookup (``GET /patients?q=``). A patient seen by
two doctors is listed under both. ``visits`` counts their visits with that doctor in the window.
Each also carries what the desk acts on: the follow-up still to happen (``next_follow_up``, past
or ahead, as ``/follow-ups`` reckons it) and what they owe on issued bills (``due_paise``).

Who and when, never what: no complaint, finding, diagnosis or medicine. Like the lookup it is
not audited; opening a visit is. Every clinic role may read it (``PATIENTS_MANAGE``).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from uuid import UUID

import structlog

from mediease_api.application.context import RequestContext
from mediease_api.application.patients.views import PatientView
from mediease_api.domain.shared.errors import InvalidValue, NotFound
from mediease_api.domain.shared.time import local_date, local_day_start
from mediease_api.ports.clock import ClockPort
from mediease_api.ports.unit_of_work import UnitOfWork

logger = structlog.get_logger(__name__)

RECENT_DEFAULT_DAYS = 7
RECENT_MAX_DAYS = 30
PER_DOCTOR = 50


@dataclass(frozen=True, slots=True)
class RecentPatientView:
    patient: PatientView
    last_visit_at: datetime
    visits: int
    next_follow_up: date | None
    due_paise: int


@dataclass(frozen=True, slots=True)
class DoctorGroup:
    doctor_id: UUID
    doctor_name: str
    patients: tuple[RecentPatientView, ...]
    more: bool  # over PER_DOCTOR in the window: the rest are found with the lookup


@dataclass(frozen=True, slots=True)
class RecentPatients:
    days: int
    since: date  # the first day of the window, in the clinic's zone
    groups: tuple[DoctorGroup, ...]


class ListRecentPatients:
    def __init__(self, *, uow: UnitOfWork, clock: ClockPort) -> None:
        self._uow = uow
        self._clock = clock

    def execute(self, ctx: RequestContext, *, days: int = RECENT_DEFAULT_DAYS) -> RecentPatients:
        if not 1 <= days <= RECENT_MAX_DAYS:
            raise InvalidValue("days", f"must be 1-{RECENT_MAX_DAYS}")
        with self._uow as uow:
            clinic = uow.clinics.get(ctx.clinic_id)
            if clinic is None:  # pragma: no cover - the request context names an existing clinic
                raise NotFound("clinic")
            tenant = uow.tenant(ctx.clinic_id)
            today = local_date(self._clock.now(), clinic.timezone)
            # "The last 7 days" includes today: from the start of the 7th day back.
            first = today - timedelta(days=days - 1)
            rows = tenant.visits.recent_patients(
                since=local_day_start(first, clinic.timezone), per_doctor=PER_DOCTOR + 1
            )
            names = {d.id: d.display_name for d in tenant.doctors.list()}
            ids = list({row.patient.id for row in rows})
            follow_ups = tenant.reminders.follow_up_dates(ids, timezone=clinic.timezone)
            dues = tenant.bills.dues_for(ids)
        by_doctor: dict[UUID, list[RecentPatientView]] = {}
        for row in rows:
            by_doctor.setdefault(row.doctor_id, []).append(
                RecentPatientView(
                    PatientView.of(row.patient, today),
                    row.last_visit_at,
                    row.visits,
                    follow_ups.get(row.patient.id),
                    dues.get(row.patient.id, 0),
                )
            )
        groups = tuple(
            DoctorGroup(
                doctor_id=doctor_id,
                doctor_name=names.get(doctor_id, ""),
                patients=tuple(seen[:PER_DOCTOR]),
                more=len(seen) > PER_DOCTOR,
            )
            for doctor_id, seen in sorted(
                by_doctor.items(), key=lambda item: (names.get(item[0], ""), str(item[0]))
            )
        )
        logger.info("patient.recent", days=days, doctors=len(groups))
        return RecentPatients(days=days, since=first, groups=groups)

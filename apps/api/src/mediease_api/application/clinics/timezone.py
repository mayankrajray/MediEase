"""MediEase changes a clinic's timezone (issue #133; Q-T1..4).

Owners cannot (issue #131, Q-C4): every session and reminder follows the zone. Ops change it only
while the clinic has no bookings today or later (Q-T1, ``CLN_CLINIC_HAS_BOOKINGS``), so nobody's
booking quietly moves. Then each doctor's future sessions are reconciled with the new zone:
sessions are keyed by their start instant, so the old ones no longer match and are removed (or
kept out of play when a cancelled appointment points at them), and the next read of a date makes
them again at the new zone's times. Reminders already queued and the current month's invoice keep
the times they were set with (Q-T3). Audited on the clinic as ``clinic.timezone_changed``, which
the owner reads in their audit log (Q-T2).
"""

from __future__ import annotations

from uuid import UUID

import structlog

from mediease_api.application.audit import record_event
from mediease_api.application.clinics.errors import ClinicHasBookings
from mediease_api.application.context import Actor
from mediease_api.application.scheduling.generation import reconcile_doctor
from mediease_api.domain.audit.actions import AuditAction
from mediease_api.domain.clinics.clinic import Clinic
from mediease_api.domain.shared.errors import InvalidValue, NotFound
from mediease_api.domain.shared.time import local_date
from mediease_api.ports.clock import ClockPort
from mediease_api.ports.ids import IdPort
from mediease_api.ports.repositories import RowLock
from mediease_api.ports.unit_of_work import UnitOfWork

logger = structlog.get_logger(__name__)


class ChangeClinicTimezone:
    def __init__(self, *, uow: UnitOfWork, clock: ClockPort, ids: IdPort) -> None:
        self._uow = uow
        self._clock = clock
        self._ids = ids

    def execute(self, actor: Actor, clinic_id: UUID, timezone: str) -> Clinic:
        timezone = timezone.strip()
        with self._uow as uow:
            now = self._clock.now()
            # The clinic row serialises this with bookings, which read it to place a session.
            clinic = uow.clinics.get(clinic_id, for_update=True)
            if clinic is None:
                raise NotFound("clinic")
            old = clinic.timezone
            if timezone == old:
                raise InvalidValue("timezone", "is already the clinic's timezone")
            clinic.update_details(now=now, timezone=timezone)  # validates the IANA name
            # The earlier of the two local days, so nothing on the day in between is missed.
            today = min(local_date(now, old), local_date(now, timezone))
            tenant = uow.tenant(clinic_id)
            booked = tenant.appointments.count_upcoming(from_date=today)
            if booked:
                raise ClinicHasBookings(booked)
            uow.clinics.update(clinic)
            for doctor in sorted(tenant.doctors.list(), key=lambda d: d.id):
                locked = tenant.doctors.get(doctor.id, lock=RowLock.UPDATE)
                assert locked is not None  # listed in this transaction
                reconcile_doctor(tenant, clinic=clinic, doctor=locked, first=today, now=now)
            record_event(
                uow,
                event_id=self._ids.new_id(),
                action=AuditAction.CLINIC_TIMEZONE_CHANGED,
                actor=actor,
                now=now,
                clinic_id=clinic_id,
                entity_type="clinic",
                entity_id=clinic_id,
                metadata={"from": old, "to": timezone},
            )
            uow.commit()
        logger.info("clinic.timezone_changed", clinic_id=str(clinic_id), to=timezone)
        return clinic

"""The clinic frame's badges (M10-P5a): a few numbers for the sidebar of every clinic role.

``GetClinicCounts`` answers, for the links in the sidebar:

- ``queue_remaining``: today's appointments not yet done (not arrived, waiting, in consultation);
- ``booking_requests_open``: online requests waiting for an answer;
- ``follow_ups_due``: follow-ups past their date with no visit since, as ``/follow-ups`` lists;
- ``dues_paise``: what patients owe on issued bills, for those who see dues.

It is scoped as *Today* is (``dashboard/today.py``): a doctor, or a practising owner asking for
``view=doctor``, gets their own queue and follow-ups and no requests or dues (``None``); front
desk and owners get the clinic's. ``dues_paise`` needs ``COLLECTION_VIEW`` and
``booking_requests_open`` needs ``APPOINTMENTS_MANAGE``; without them they are ``None``, so the
screen shows no badge. Counts only, never names or clinical text. Like *Today*, reading the queue
generates today's sessions first, so the badge and the queue agree.
"""

from __future__ import annotations

from dataclasses import dataclass

from mediease_api.application.context import RequestContext
from mediease_api.application.dashboard.today import View, doctor_view
from mediease_api.application.scheduling.schedules import load_clinic
from mediease_api.application.scheduling.sessions import sessions_for_date
from mediease_api.domain.identity.permissions import Permission
from mediease_api.domain.shared.time import local_date
from mediease_api.ports.clock import ClockPort
from mediease_api.ports.dashboard import StatusCounts
from mediease_api.ports.ids import IdPort
from mediease_api.ports.unit_of_work import UnitOfWork


@dataclass(frozen=True, slots=True)
class ClinicCounts:
    queue_remaining: int
    booking_requests_open: int | None
    follow_ups_due: int
    dues_paise: int | None


class GetClinicCounts:
    def __init__(self, *, uow: UnitOfWork, clock: ClockPort, ids: IdPort) -> None:
        self._uow = uow
        self._clock = clock
        self._ids = ids

    def execute(self, ctx: RequestContext, view: View | None = None) -> ClinicCounts:
        with self._uow as uow:
            clinic = load_clinic(uow, ctx.clinic_id)
            tenant = uow.tenant(ctx.clinic_id)
            now = self._clock.now()
            today = local_date(now, clinic.timezone)
            doctor_id = doctor_view(tenant.doctors, ctx, view)
            clinic_scope = doctor_id is None

            sessions, _ = sessions_for_date(
                tenant, clinic, today, doctor_id=doctor_id, ids=self._ids, now=now
            )
            reads = tenant.dashboard
            counts = StatusCounts.sum(
                reads.status_counts_by_session([s.id for s in sessions]).values()
            )
            requests = (
                tenant.booking_requests.counts(now, days=30).open
                if clinic_scope and ctx.allows(Permission.APPOINTMENTS_MANAGE)
                else None
            )
            result = ClinicCounts(
                queue_remaining=counts.not_arrived + counts.waiting + counts.in_consultation,
                booking_requests_open=requests,
                follow_ups_due=reads.pending_follow_up_count(
                    today=today, timezone=clinic.timezone, doctor_id=doctor_id
                ),
                dues_paise=(
                    tenant.bills.dues_summary().total_paise
                    if clinic_scope and ctx.allows(Permission.COLLECTION_VIEW)
                    else None
                ),
            )
            # Generating today's sessions may have inserted rows; keep them, as the queue does.
            uow.commit()
        return result

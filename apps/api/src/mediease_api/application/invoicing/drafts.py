"""The month-end invoice drafts (M8-P5 rules 2 and 3; FR-BIL-WA-02; Q8).

``SweepInvoiceDrafts`` runs every hour for the whole platform. For each active clinic it enqueues
one ``draft_invoice`` job for the month that last ended in the clinic's zone; the dedupe key names
the clinic and the month, so that is once per month however often the sweep runs.

``DraftInvoice`` drafts that month only while it is still the month that last ended, so a month
ops voided is not drafted again by a late or repeated job; ops draft it again on purpose
(``draft_month``). A draft is built from this clinic's subscription and ledger only, records the
counts ops check before issuing (rule 3), and is not made when there is nothing to charge.
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

import structlog

from mediease_api.application.subscriptions.plans import load_subscription
from mediease_api.domain.invoicing.draft import build_lines, month_window
from mediease_api.domain.invoicing.invoice import Invoice
from mediease_api.domain.invoicing.usage import billing_period, period_bounds, previous_period
from mediease_api.domain.jobs.job import DRAFT_INVOICE_KIND, ClaimedJob, NewJob
from mediease_api.domain.jobs.retry import JobFailure
from mediease_api.domain.shared.errors import InvalidValue, NotFound
from mediease_api.ports.clock import ClockPort
from mediease_api.ports.ids import IdPort
from mediease_api.ports.unit_of_work import UnitOfWork

logger = structlog.get_logger(__name__)


def draft_month(
    uow: UnitOfWork, clinic_id: UUID, period: str, *, ids: IdPort, now: datetime
) -> Invoice | None:
    """The month's draft, in the caller's transaction; None if the month already has an open
    invoice or there is nothing to charge."""
    period_bounds(period)
    # The clinic row serialises the job and an ops request for the same month.
    clinic = uow.clinics.get(clinic_id, for_update=True)
    if clinic is None:
        raise NotFound("clinic")
    tenant = uow.tenant(clinic_id)
    if tenant.invoices.for_period(period) is not None:
        return None
    subscription = load_subscription(uow, clinic_id, now)
    lines = build_lines(
        subscription=subscription,
        period=period,
        timezone=clinic.timezone,
        rates=uow.rates.book(),
        usage=tenant.usage.for_period(period),
    )
    if not lines:
        return None
    window = month_window(subscription, period, clinic.timezone)
    invoice = Invoice.draft(
        id=ids.new_id(),
        clinic_id=clinic_id,
        period=period,
        plan=subscription.plan,
        lines=lines,
        unpriced_messages=tenant.usage.unpriced_messages(window.start, window.end),
        unrecorded_messages=tenant.usage.unrecorded_messages(window.start, window.end),
        now=now,
    )
    tenant.invoices.add(invoice)
    logger.info(
        "invoice.drafted",
        clinic_id=str(clinic_id),
        invoice_id=str(invoice.id),
        period=period,
        unpriced=invoice.unpriced_messages,
        unrecorded=invoice.unrecorded_messages,
    )
    if invoice.unrecorded_messages:
        # Rule 3: a priced message missing from the ledger is a fault, not a billing choice.
        logger.warning(
            "invoice.unrecorded_messages",
            clinic_id=str(clinic_id),
            period=period,
            count=invoice.unrecorded_messages,
        )
    return invoice


class SweepInvoiceDrafts:
    def __init__(self, *, uow: UnitOfWork, clock: ClockPort, ids: IdPort) -> None:
        self._uow = uow
        self._clock = clock
        self._ids = ids

    def __call__(self, job: ClaimedJob) -> None:
        now = self._clock.now()
        enqueued = 0
        with self._uow as uow:
            for clinic in uow.clinics.list_active():
                period = previous_period(billing_period(now, clinic.timezone))
                added = uow.jobs.enqueue(
                    NewJob.create(
                        id=self._ids.new_id(),
                        kind=DRAFT_INVOICE_KIND,
                        now=now,
                        clinic_id=clinic.id,
                        payload={"period": period},
                        request_id=job.request_id,
                        dedupe_key=f"{DRAFT_INVOICE_KIND}:{clinic.id}:{period}",
                    )
                )
                enqueued += int(added)
            uow.commit()
        if enqueued:
            logger.info("invoice.sweep", clinics=enqueued)


class DraftInvoice:
    def __init__(self, *, uow: UnitOfWork, clock: ClockPort, ids: IdPort) -> None:
        self._uow = uow
        self._clock = clock
        self._ids = ids

    def __call__(self, job: ClaimedJob) -> None:
        try:
            if job.clinic_id is None:
                raise ValueError("an invoice draft belongs to a clinic")
            clinic_id: UUID = job.clinic_id
            period = str(job.payload["period"])
            period_bounds(period)
        except (KeyError, ValueError, InvalidValue):
            raise JobFailure("JOB_HANDLER_ERROR", retryable=False) from None
        now = self._clock.now()
        with self._uow as uow:
            clinic = uow.clinics.get(clinic_id)
            if clinic is None:
                return
            if period != previous_period(billing_period(now, clinic.timezone)):
                logger.info(
                    "invoice.draft_skipped", clinic_id=str(clinic_id), period=period, reason="stale"
                )
                return
            draft_month(uow, clinic_id, period, ids=self._ids, now=now)
            uow.commit()

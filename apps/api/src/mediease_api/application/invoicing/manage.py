"""What ops and owners do with MediEase's invoices (M8-P5 rules 4 and 5; Q8).

Ops (the billing console) list every clinic's invoices through the reviewed lookup, then read and
change one through its clinic's repository: issue a draft (numbered, the owners told in the app
and by email), mark an issued one paid with the UPI reference, discard a draft, draft a month
again, or cancel an issued or paid one with a credit note (the owners told again). Owners read
their clinic's issued, paid and cancelled invoices only, never a draft or a void one. Every
change by ops is audited on the clinic.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

import structlog

from mediease_api.application.audit import record_event
from mediease_api.application.context import Actor, RequestContext
from mediease_api.application.invoicing.drafts import draft_month
from mediease_api.application.notifications.service import publish
from mediease_api.domain.audit.actions import AuditAction
from mediease_api.domain.identity.membership import MembershipStatus, Role
from mediease_api.domain.invoicing.invoice import (
    CANCELLABLE,
    INVOICE_ZONE,
    Invoice,
    InvoiceNotCancellable,
    InvoiceNotDraft,
    InvoiceStatus,
    financial_year,
)
from mediease_api.domain.invoicing.usage import billing_period, period_bounds
from mediease_api.domain.jobs.job import INVOICE_EMAIL_KIND, NewJob
from mediease_api.domain.notifications.events import InvoiceCredited, InvoiceIssued
from mediease_api.domain.shared.errors import DomainError, NotFound
from mediease_api.domain.shared.time import local_date
from mediease_api.ports.clock import ClockPort
from mediease_api.ports.ids import IdPort
from mediease_api.ports.invoicing import InvoiceSummary
from mediease_api.ports.unit_of_work import UnitOfWork

logger = structlog.get_logger(__name__)

ENTITY = "invoice"
# What an owner may see: never a draft or a void one (rule 4); a cancelled one with its
# credit note.
OWNER_STATUSES = (InvoiceStatus.ISSUED, InvoiceStatus.PAID, InvoiceStatus.CANCELLED)
# The email job's ``document`` for a credit note; an issue's job has none.
CREDIT_NOTE_DOCUMENT = "credit_note"


class NothingToInvoice(DomainError):
    """Ops asked for a draft of a month with an open invoice or nothing to charge."""

    code = "SUB_NOTHING_TO_INVOICE"

    def __init__(self) -> None:
        super().__init__("That month already has an invoice, or there is nothing to charge for it.")


class MonthNotEnded(DomainError):
    """Ops asked for a draft of the clinic's current month, or a later one."""

    code = "SUB_MONTH_NOT_ENDED"

    def __init__(self) -> None:
        super().__init__("Only a month that has ended can be invoiced.")


def load_invoice(uow: UnitOfWork, invoice_id: UUID, *, for_update: bool = False) -> Invoice:
    clinic_id = uow.invoice_lookup.clinic_of(invoice_id)
    if clinic_id is None:
        raise NotFound(ENTITY)
    invoice = uow.tenant(clinic_id).invoices.get(invoice_id, for_update=for_update)
    if invoice is None:  # pragma: no cover - the lookup just found it
        raise NotFound(ENTITY)
    return invoice


class _UseCase:
    def __init__(self, *, uow: UnitOfWork, clock: ClockPort, ids: IdPort) -> None:
        self._uow = uow
        self._clock = clock
        self._ids = ids

    def _audit(
        self, uow: UnitOfWork, action: AuditAction, actor: Actor, invoice: Invoice, now: datetime
    ) -> None:
        metadata = {"period": invoice.period}
        if invoice.number is not None:
            metadata["number"] = invoice.number
        if invoice.credit_number is not None:
            metadata["credit_number"] = invoice.credit_number
        record_event(
            uow,
            event_id=self._ids.new_id(),
            action=action,
            actor=actor,
            now=now,
            clinic_id=invoice.clinic_id,
            entity_type=ENTITY,
            entity_id=invoice.id,
            metadata=metadata,
        )

    def _email_owners(
        self, uow: UnitOfWork, invoice: Invoice, now: datetime, *, document: str | None
    ) -> None:
        """One email job per active owner, so a failed send retries for that owner only."""
        for membership in uow.tenant(invoice.clinic_id).memberships.list():
            if (
                membership.role is not Role.OWNER
                or membership.status is not MembershipStatus.ACTIVE
            ):
                continue
            payload = {"invoice_id": str(invoice.id), "user_id": str(membership.user_id)}
            key = f"{INVOICE_EMAIL_KIND}:{invoice.id}:{membership.user_id}"
            if document is not None:
                payload["document"] = document
                key = f"{INVOICE_EMAIL_KIND}:{document}:{invoice.id}:{membership.user_id}"
            uow.jobs.enqueue(
                NewJob.create(
                    id=self._ids.new_id(),
                    kind=INVOICE_EMAIL_KIND,
                    now=now,
                    clinic_id=invoice.clinic_id,
                    payload=payload,
                    dedupe_key=key,
                )
            )


class ListOpsInvoices(_UseCase):
    def execute(self, *, period: str | None) -> Sequence[InvoiceSummary]:
        if period is not None:
            period_bounds(period)
        with self._uow as uow:
            return uow.invoice_lookup.summaries(period=period, statuses=list(InvoiceStatus))


class GetOpsInvoice(_UseCase):
    def execute(self, invoice_id: UUID) -> Invoice:
        with self._uow as uow:
            return load_invoice(uow, invoice_id)


class IssueInvoice(_UseCase):
    """Rule 4: numbered and frozen; each active owner is told in the app and by email."""

    def execute(self, actor: Actor, invoice_id: UUID) -> Invoice:
        with self._uow as uow:
            now = self._clock.now()
            invoice = load_invoice(uow, invoice_id, for_update=True)
            tenant = uow.tenant(invoice.clinic_id)
            # A number is taken only for a draft, so the series never skips one.
            if invoice.status is not InvoiceStatus.DRAFT:
                raise InvoiceNotDraft()
            year = financial_year(local_date(now, INVOICE_ZONE))
            invoice.issue(seq=uow.invoice_series.next_seq(year), by=actor.user_id, now=now)
            tenant.invoices.update(invoice)
            self._audit(uow, AuditAction.INVOICE_ISSUED, actor, invoice, now)
            publish(
                uow,
                InvoiceIssued(invoice.id),
                clinic_id=invoice.clinic_id,
                ids=self._ids,
                now=now,
                request_id=actor.info.request_id,
            )
            self._email_owners(uow, invoice, now, document=None)
            uow.commit()
        logger.info("invoice.issued", invoice_id=str(invoice.id), number=invoice.number)
        return invoice


class MarkInvoicePaid(_UseCase):
    """Rule 5: the UPI reference the clinic paid with (Q8); it is not written to the audit log."""

    def execute(self, actor: Actor, invoice_id: UUID, reference: str) -> Invoice:
        with self._uow as uow:
            now = self._clock.now()
            invoice = load_invoice(uow, invoice_id, for_update=True)
            invoice.mark_paid(reference=reference, by=actor.user_id, now=now)
            uow.tenant(invoice.clinic_id).invoices.update(invoice)
            self._audit(uow, AuditAction.INVOICE_PAID, actor, invoice, now)
            uow.commit()
        logger.info("invoice.paid", invoice_id=str(invoice.id))
        return invoice


class VoidInvoice(_UseCase):
    """Rule 5: ops discard a draft; the month may then be drafted again on purpose."""

    def execute(self, actor: Actor, invoice_id: UUID) -> Invoice:
        with self._uow as uow:
            now = self._clock.now()
            invoice = load_invoice(uow, invoice_id, for_update=True)
            invoice.void(by=actor.user_id, now=now)
            uow.tenant(invoice.clinic_id).invoices.update(invoice)
            self._audit(uow, AuditAction.INVOICE_VOIDED, actor, invoice, now)
            uow.commit()
        logger.info("invoice.voided", invoice_id=str(invoice.id))
        return invoice


class CancelInvoice(_UseCase):
    """Q-CN-1..6: a credit note cancels an issued or paid invoice in full, numbered in its own
    series, with the reason the owner reads. The owners are told in the app and by email; the
    month may then be drafted again on purpose. The reason is not written to the audit log."""

    def execute(self, actor: Actor, invoice_id: UUID, reason: str) -> Invoice:
        with self._uow as uow:
            now = self._clock.now()
            invoice = load_invoice(uow, invoice_id, for_update=True)
            # A number is taken only for an invoice that can be cancelled, so the series never
            # skips one.
            if invoice.status not in CANCELLABLE:
                raise InvoiceNotCancellable()
            year = financial_year(local_date(now, INVOICE_ZONE))
            invoice.cancel(
                seq=uow.invoice_series.next_credit_seq(year),
                reason=reason,
                by=actor.user_id,
                now=now,
            )
            uow.tenant(invoice.clinic_id).invoices.update(invoice)
            self._audit(uow, AuditAction.INVOICE_CREDITED, actor, invoice, now)
            publish(
                uow,
                InvoiceCredited(invoice.id),
                clinic_id=invoice.clinic_id,
                ids=self._ids,
                now=now,
                request_id=actor.info.request_id,
            )
            self._email_owners(uow, invoice, now, document=CREDIT_NOTE_DOCUMENT)
            uow.commit()
        logger.info(
            "invoice.credited", invoice_id=str(invoice.id), credit_number=invoice.credit_number
        )
        return invoice


class DraftInvoiceAgain(_UseCase):
    """Rule 5: ops draft a month again (after voiding it, or a month the job did not cover).

    Only a month that has ended in the clinic's zone: a month still running would be charged
    for part of its usage and then never drafted again.
    """

    def execute(self, actor: Actor, clinic_id: UUID, period: str) -> Invoice:
        period_bounds(period)
        with self._uow as uow:
            now = self._clock.now()
            clinic = uow.clinics.get(clinic_id)
            if clinic is None:
                raise NotFound("clinic")
            # "YYYY-MM" strings sort as the months do.
            if period >= billing_period(now, clinic.timezone):
                raise MonthNotEnded()
            invoice = draft_month(uow, clinic_id, period, ids=self._ids, now=now)
            if invoice is None:
                raise NothingToInvoice()
            self._audit(uow, AuditAction.INVOICE_DRAFTED, actor, invoice, now)
            uow.commit()
        return invoice


class ListClinicInvoices(_UseCase):
    def execute(self, ctx: RequestContext) -> Sequence[Invoice]:
        with self._uow as uow:
            return uow.tenant(ctx.clinic_id).invoices.list(OWNER_STATUSES)


class GetClinicInvoice(_UseCase):
    def execute(self, ctx: RequestContext, invoice_id: UUID) -> Invoice:
        with self._uow as uow:
            invoice = uow.tenant(ctx.clinic_id).invoices.get(invoice_id)
        if invoice is None or invoice.status not in OWNER_STATUSES:
            raise NotFound(ENTITY)
        return invoice

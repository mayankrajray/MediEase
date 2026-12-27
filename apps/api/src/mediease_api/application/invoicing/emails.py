"""The ``send_invoice_email`` job: one owner's email that an invoice was issued (M8-P5; Q8).

Issuing enqueues one job per owner with an email address, so a failed send retries for that owner
only. The worker re-reads the invoice and the member: a member no longer an active owner, a
disabled account or an invoice voided since gets nothing.
"""

from __future__ import annotations

from uuid import UUID

import structlog

from mediease_api.application.auth import email_templates
from mediease_api.domain.billing.receipt import format_rupees
from mediease_api.domain.identity.membership import MembershipStatus, Role
from mediease_api.domain.invoicing.draft import month_name
from mediease_api.domain.invoicing.invoice import InvoiceStatus
from mediease_api.domain.jobs.job import ClaimedJob
from mediease_api.domain.jobs.retry import JobFailure
from mediease_api.ports.email import EmailFailed, EmailMessage, EmailPort
from mediease_api.ports.unit_of_work import UnitOfWork

logger = structlog.get_logger(__name__)

INVOICES_PATH = "/settings/invoices"


class SendInvoiceEmail:
    def __init__(self, *, uow: UnitOfWork, email: EmailPort, public_base_url: str) -> None:
        self._uow = uow
        self._email = email
        self._base = public_base_url.rstrip("/")

    def __call__(self, job: ClaimedJob) -> None:
        try:
            if job.clinic_id is None:
                raise ValueError("an invoice belongs to a clinic")
            clinic_id: UUID = job.clinic_id
            invoice_id = UUID(str(job.payload["invoice_id"]))
            user_id = UUID(str(job.payload["user_id"]))
        except (KeyError, ValueError):
            raise JobFailure("JOB_HANDLER_ERROR", retryable=False) from None
        message = self._prepare(clinic_id, invoice_id, user_id)
        if message is None:
            return
        try:
            self._email.send(message)
        except EmailFailed as failure:
            logger.warning(
                "email.failed",
                email="invoice_issued",
                reason=failure.reason,
                retryable=failure.retryable,
                attempt=job.attempts,
            )
            raise JobFailure(
                f"EMAIL_{failure.reason.upper()}", retryable=failure.retryable
            ) from None
        logger.info(
            "email.invoice_issued_sent",
            clinic_id=str(clinic_id),
            invoice_id=str(invoice_id),
            to=message.to.masked(),
        )

    def _prepare(self, clinic_id: UUID, invoice_id: UUID, user_id: UUID) -> EmailMessage | None:
        with self._uow as uow:
            clinic = uow.clinics.get(clinic_id)
            tenant = uow.tenant(clinic_id)
            invoice = tenant.invoices.get(invoice_id)
            user = uow.users.get(user_id)
            owner = next(
                (
                    m
                    for m in tenant.memberships.list()
                    if m.user_id == user_id
                    and m.role is Role.OWNER
                    and m.status is MembershipStatus.ACTIVE
                ),
                None,
            )
            skip = None
            if clinic is None or invoice is None or user is None or owner is None:
                skip = "not_an_owner"
            elif invoice.status not in (InvoiceStatus.ISSUED, InvoiceStatus.PAID):
                skip = "not_issued"
            elif user.email is None or not user.is_active:
                skip = "no_email"
            if skip is not None:
                logger.info(
                    "email.skipped", email="invoice_issued", invoice_id=str(invoice_id), reason=skip
                )
                return None
            assert clinic is not None and invoice is not None and user is not None
            assert user.email is not None and invoice.number is not None
            rendered = email_templates.invoice_issued(
                user.full_name,
                clinic.name,
                invoice.number,
                month_name(invoice.period),
                format_rupees(invoice.total_paise),
                f"{self._base}{INVOICES_PATH}",
            )
            return EmailMessage(
                to=user.email, subject=rendered.subject, text=rendered.text, html=rendered.html
            )

"""A clinic's monthly MediEase invoice (M8-P5 rules 2-5; FR-BIL-WA-02; M8 Q5, Q7, Q8).

``DRAFT`` → ``ISSUED`` → ``PAID``, or a draft → ``VOID``. The month-end job makes the draft; ops
issue it, which numbers and freezes it; ops mark it paid with the UPI reference. A void month may
be drafted again. Amounts are integer paise; prices include GST and no tax line is shown, because
MediEase has no GSTIN yet (Q5).

An issued or paid invoice is never changed. Ops cancel it in full with a **credit note** (M8
credit notes, Q-CN-1..6): ``ISSUED`` or ``PAID`` → ``CANCELLED``, numbered in its own series
(``ME/CN/2026-27/0001``) with the reason, which the owner sees. A paid one keeps its payment; the
money is settled with the clinic outside MediEase. A cancelled month may be drafted again.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from enum import StrEnum
from uuid import UUID

from mediease_api.domain.shared.errors import DomainError, InvalidValue
from mediease_api.domain.shared.time import local_date, require_utc
from mediease_api.domain.subscriptions.subscription import Plan

# Q7: MediEase is in India, so its invoices are numbered by the Indian financial year.
INVOICE_ZONE = "Asia/Kolkata"
NUMBER_PREFIX = "ME"
REFERENCE_MAX = 100
CREDIT_REASON_MAX = 200


class InvoiceStatus(StrEnum):
    DRAFT = "DRAFT"
    ISSUED = "ISSUED"
    PAID = "PAID"
    VOID = "VOID"
    # Cancelled in full by a credit note.
    CANCELLED = "CANCELLED"


class LineKind(StrEnum):
    SUBSCRIPTION = "SUBSCRIPTION"
    WHATSAPP = "WHATSAPP"
    SMS = "SMS"
    MARKUP = "MARKUP"


class InvoiceNotDraft(DomainError):
    """Only a draft can be issued or voided."""

    code = "SUB_INVOICE_NOT_DRAFT"

    def __init__(self) -> None:
        super().__init__("Only a draft invoice can be issued or voided.")


class InvoiceNotIssued(DomainError):
    """Only an issued, unpaid invoice can be marked paid."""

    code = "SUB_INVOICE_NOT_ISSUED"

    def __init__(self) -> None:
        super().__init__("Only an issued invoice can be marked paid.")


class InvoiceNotCancellable(DomainError):
    """Only an issued or paid invoice is cancelled by a credit note; a draft is voided."""

    code = "SUB_INVOICE_NOT_CANCELLABLE"

    def __init__(self) -> None:
        super().__init__("Only an issued or paid invoice can be cancelled with a credit note.")


# The states that hold a number and the money, which a credit note cancels.
CANCELLABLE = frozenset({InvoiceStatus.ISSUED, InvoiceStatus.PAID})
# The states that take the month: one per clinic and month (rule 5).
OPEN_STATUSES = frozenset({InvoiceStatus.DRAFT, InvoiceStatus.ISSUED, InvoiceStatus.PAID})


def financial_year(day: date) -> str:
    """Q7: the Indian financial year of ``day``, April to March: 2026-12-27 is ``2026-27``."""
    start = day.year if day.month >= 4 else day.year - 1
    return f"{start}-{(start + 1) % 100:02d}"


def format_number(year: str, seq: int) -> str:
    """Q7: ``ME/2026-27/0001``."""
    return f"{NUMBER_PREFIX}/{year}/{seq:04d}"


def format_credit_number(year: str, seq: int) -> str:
    """Q-CN-1: credit notes have their own series, ``ME/CN/2026-27/0001``."""
    return f"{NUMBER_PREFIX}/CN/{year}/{seq:04d}"


@dataclass(frozen=True, slots=True)
class InvoiceLine:
    position: int
    kind: LineKind
    description: str
    quantity: int
    amount_paise: int

    def __post_init__(self) -> None:
        if self.amount_paise < 0:
            raise InvalidValue("amount_paise", "must not be negative")
        if self.quantity < 0:
            raise InvalidValue("quantity", "must not be negative")
        if not self.description.strip():
            raise InvalidValue("description", "must not be empty")


@dataclass(slots=True)
class Invoice:
    """Build drafts with ``Invoice.draft``; the constructor rehydrates."""

    id: UUID
    clinic_id: UUID
    period: str
    status: InvoiceStatus
    plan: Plan
    lines: tuple[InvoiceLine, ...]
    total_paise: int
    # Rule 3: for ops to see before issuing.
    unpriced_messages: int
    unrecorded_messages: int
    created_at: datetime
    updated_at: datetime
    number: str | None = None
    financial_year: str | None = None
    seq: int | None = None
    issued_at: datetime | None = None
    issued_by: UUID | None = None
    paid_at: datetime | None = None
    paid_by: UUID | None = None
    paid_reference: str | None = None
    voided_at: datetime | None = None
    voided_by: UUID | None = None
    credit_number: str | None = None
    credit_financial_year: str | None = None
    credit_seq: int | None = None
    credited_at: datetime | None = None
    credited_by: UUID | None = None
    credit_reason: str | None = None

    @classmethod
    def draft(
        cls,
        *,
        id: UUID,
        clinic_id: UUID,
        period: str,
        plan: Plan,
        lines: tuple[InvoiceLine, ...],
        unpriced_messages: int,
        unrecorded_messages: int,
        now: datetime,
    ) -> Invoice:
        if not lines:
            raise InvalidValue("lines", "an invoice needs at least one line")
        now = require_utc(now, "now")
        return cls(
            id=id,
            clinic_id=clinic_id,
            period=period,
            status=InvoiceStatus.DRAFT,
            plan=plan,
            lines=lines,
            total_paise=sum(line.amount_paise for line in lines),
            unpriced_messages=unpriced_messages,
            unrecorded_messages=unrecorded_messages,
            created_at=now,
            updated_at=now,
        )

    def issue(self, *, seq: int, by: UUID, now: datetime) -> None:
        """Rule 4: numbered in the financial year of the day it is issued, then frozen."""
        if self.status is not InvoiceStatus.DRAFT:
            raise InvoiceNotDraft()
        now = require_utc(now, "now")
        self.financial_year = financial_year(local_date(now, INVOICE_ZONE))
        self.seq = seq
        self.number = format_number(self.financial_year, seq)
        self.status = InvoiceStatus.ISSUED
        self.issued_at = now
        self.issued_by = by
        self.updated_at = now

    def mark_paid(self, *, reference: str, by: UUID, now: datetime) -> None:
        """Rule 5: the UPI reference the clinic paid with (Q8)."""
        if self.status is not InvoiceStatus.ISSUED:
            raise InvoiceNotIssued()
        reference = reference.strip()
        if not reference or len(reference) > REFERENCE_MAX:
            raise InvalidValue("reference", f"must be 1-{REFERENCE_MAX} characters")
        now = require_utc(now, "now")
        self.status = InvoiceStatus.PAID
        self.paid_reference = reference
        self.paid_at = now
        self.paid_by = by
        self.updated_at = now

    def void(self, *, by: UUID, now: datetime) -> None:
        """Rule 5: a draft ops will not issue; the month may be drafted again."""
        if self.status is not InvoiceStatus.DRAFT:
            raise InvoiceNotDraft()
        now = require_utc(now, "now")
        self.status = InvoiceStatus.VOID
        self.voided_at = now
        self.voided_by = by
        self.updated_at = now

    def cancel(self, *, seq: int, reason: str, by: UUID, now: datetime) -> None:
        """Q-CN-1..3: a credit note for the whole total, numbered in its own series in the
        financial year of the day it is issued, with the reason the owner reads."""
        if self.status not in CANCELLABLE:
            raise InvoiceNotCancellable()
        reason = " ".join(reason.split())
        if not reason or len(reason) > CREDIT_REASON_MAX:
            raise InvalidValue("reason", f"must be 1-{CREDIT_REASON_MAX} characters")
        now = require_utc(now, "now")
        self.credit_financial_year = financial_year(local_date(now, INVOICE_ZONE))
        self.credit_seq = seq
        self.credit_number = format_credit_number(self.credit_financial_year, seq)
        self.credit_reason = reason
        self.credited_at = now
        self.credited_by = by
        self.status = InvoiceStatus.CANCELLED
        self.updated_at = now

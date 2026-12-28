"""MediEase's invoices to clinics: rates, the usage ledger, invoices, numbers (M8-P5)."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol
from uuid import UUID

from mediease_api.domain.invoicing.invoice import Invoice, InvoiceStatus
from mediease_api.domain.invoicing.rates import RateBook
from mediease_api.domain.invoicing.usage import UsageEntry
from mediease_api.domain.subscriptions.subscription import Plan


class RateRepository(Protocol):
    """Plan prices and usage markups (platform data, M8 Q2, Q4)."""

    def book(self) -> RateBook: ...


class UsageRepository(Protocol):
    """One clinic's messaging usage ledger (tenant-scoped, append-only)."""

    def add(self, entry: UsageEntry) -> None: ...

    def for_period(self, period: str) -> Sequence[UsageEntry]: ...

    def unpriced_messages(self, start: datetime, end: datetime) -> int:
        """Rule 3: messages delivered (WhatsApp) or sent (SMS) in ``[start, end)`` whose cost is
        still unknown."""
        ...

    def unrecorded_messages(self, start: datetime, end: datetime) -> int:
        """Rule 3: priced messages of ``[start, end)`` with a cost above zero but no ledger row;
        anything but zero is a fault for ops to look at."""
        ...


class InvoiceRepository(Protocol):
    """One clinic's invoices (tenant-scoped)."""

    def add(self, invoice: Invoice) -> None: ...

    def get(self, invoice_id: UUID, *, for_update: bool = False) -> Invoice | None: ...

    def update(self, invoice: Invoice) -> None:
        """The status and its fields; lines and amounts never change after the draft."""
        ...

    def for_period(self, period: str) -> Invoice | None:
        """The month's invoice that is neither void nor cancelled, if any."""
        ...

    def list(self, statuses: Sequence[InvoiceStatus]) -> Sequence[Invoice]:
        """Newest month first."""
        ...


@dataclass(frozen=True, slots=True)
class InvoiceSummary:
    """One invoice as the ops list shows it: no lines, the clinic's name."""

    invoice_id: UUID
    clinic_id: UUID
    clinic_name: str
    period: str
    status: InvoiceStatus
    plan: Plan
    number: str | None
    total_paise: int
    unpriced_messages: int
    unrecorded_messages: int
    issued_at: datetime | None
    paid_at: datetime | None
    credit_number: str | None = None
    credited_at: datetime | None = None


class InvoiceLookup(Protocol):
    """Reviewed cross-clinic read (M8-P5): ops work on every clinic's invoices. It returns the
    clinic of an invoice and summaries (amounts, states, the clinic's name), never a patient or a
    message; each invoice is then read and changed through its clinic's repository."""

    def clinic_of(self, invoice_id: UUID) -> UUID | None: ...

    def summaries(
        self, *, period: str | None, statuses: Sequence[InvoiceStatus]
    ) -> Sequence[InvoiceSummary]:
        """Newest month first, then by clinic name."""
        ...


class InvoiceSeries(Protocol):
    def next_seq(self, financial_year: str) -> int:
        """Q7: the next number in the year's series; concurrent callers get different ones."""
        ...

    def next_credit_seq(self, financial_year: str) -> int:
        """Q-CN-1: the same, in the year's credit note series."""
        ...

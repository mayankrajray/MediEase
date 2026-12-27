"""MediEase's invoices to clinics: rates, the usage ledger, invoices, numbers (M8-P5)."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import Protocol
from uuid import UUID

from mediease_api.domain.invoicing.invoice import Invoice, InvoiceStatus
from mediease_api.domain.invoicing.rates import RateBook
from mediease_api.domain.invoicing.usage import UsageEntry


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
        """The month's invoice that is not void, if any."""
        ...

    def list(self, statuses: Sequence[InvoiceStatus]) -> Sequence[Invoice]:
        """Newest month first."""
        ...


class InvoiceSeries(Protocol):
    def next_seq(self, financial_year: str) -> int:
        """Q7: the next number in the year's series; concurrent callers get different ones."""
        ...

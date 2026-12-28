"""MediEase's invoices to clinics (M8-P5; ports/invoicing.py).

``SqlAlchemyUsageRepository`` and ``SqlAlchemyInvoiceRepository`` are tenant-scoped like every
clinic table; invoice lines are read only joined to this clinic's invoice. Rates and the number
series are platform data.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from mediease_api.adapters.db.models.clinics import ClinicRow
from mediease_api.adapters.db.models.invoicing import (
    CreditNoteSeriesRow,
    InvoiceLineRow,
    InvoiceRow,
    InvoiceSeriesRow,
    MessagingUsageRow,
    PlanPriceRow,
    UsageMarkupRow,
)
from mediease_api.adapters.db.tenancy import TenantScopedRepository
from mediease_api.domain.invoicing.invoice import (
    OPEN_STATUSES,
    Invoice,
    InvoiceLine,
    InvoiceStatus,
    LineKind,
)
from mediease_api.domain.invoicing.rates import Markup, PlanPrice, RateBook
from mediease_api.domain.invoicing.usage import UsageEntry
from mediease_api.domain.messaging.message import Channel
from mediease_api.domain.shared.errors import NotFound
from mediease_api.domain.subscriptions.subscription import Plan
from mediease_api.ports.invoicing import InvoiceSummary


class SqlAlchemyRateRepository:
    def __init__(self, session: Session) -> None:
        self._session = session

    def book(self) -> RateBook:
        prices = [
            PlanPrice(Plan(r.plan), r.effective_from, r.monthly_paise)
            for r in self._session.scalars(select(PlanPriceRow))
        ]
        markups = [
            Markup(r.effective_from, r.basis_points)
            for r in self._session.scalars(select(UsageMarkupRow))
        ]
        return RateBook(prices, markups)


class SqlAlchemyInvoiceSeries:
    def __init__(self, session: Session) -> None:
        self._session = session

    def next_seq(self, financial_year: str) -> int:
        return self._next(InvoiceSeriesRow, financial_year)

    def next_credit_seq(self, financial_year: str) -> int:
        return self._next(CreditNoteSeriesRow, financial_year)

    def _next(self, table: type[InvoiceSeriesRow | CreditNoteSeriesRow], year: str) -> int:
        # One statement: the row lock serialises concurrent callers, and the first of a year
        # starts the series at 1.
        query = (
            insert(table)
            .values(financial_year=year, last_number=1)
            .on_conflict_do_update(
                index_elements=[table.financial_year],
                set_={"last_number": table.last_number + 1},
            )
            .returning(table.last_number)
        )
        return int(self._session.execute(query).scalar_one())


def _entry(row: MessagingUsageRow) -> UsageEntry:
    return UsageEntry(
        id=row.id,
        clinic_id=row.clinic_id,
        message_id=row.message_id,
        channel=Channel(row.channel),
        category=row.category,
        units=row.units,
        cost_millipaise=row.cost_millipaise,
        markup_basis_points=row.markup_basis_points,
        billing_period=row.billing_period,
        recorded_at=row.recorded_at.astimezone(UTC),
    )


# A message's own time of settling: delivery for WhatsApp, acceptance for SMS (R18).
_SETTLED_AT = (
    "CASE WHEN m.channel = 'WHATSAPP' THEN m.delivered_at WHEN m.channel = 'SMS' THEN m.sent_at END"
)

# M8-P1 (Q-P1-1): a message from the clinic's own number is billed by Meta, never by MediEase.
_UNPRICED = text(
    f"SELECT count(*) FROM messages m WHERE m.clinic_id = :clinic AND m.connection_id IS NULL"
    f" AND m.cost_millipaise IS NULL AND {_SETTLED_AT} >= :start AND {_SETTLED_AT} < :end"
)

_UNRECORDED = text(
    f"SELECT count(*) FROM messages m WHERE m.clinic_id = :clinic AND m.connection_id IS NULL"
    f" AND m.cost_millipaise > 0 AND {_SETTLED_AT} >= :start AND {_SETTLED_AT} < :end"
    " AND NOT EXISTS (SELECT 1 FROM messaging_usage u"
    " WHERE u.clinic_id = :clinic AND u.message_id = m.id)"
)


class SqlAlchemyUsageRepository(TenantScopedRepository[MessagingUsageRow]):
    model = MessagingUsageRow
    entity_name = "usage"

    def add(self, entry: UsageEntry) -> None:
        self._check_owned(entry.clinic_id)
        self._session.add(
            MessagingUsageRow(
                id=entry.id,
                clinic_id=entry.clinic_id,
                message_id=entry.message_id,
                channel=entry.channel.value,
                category=entry.category,
                units=entry.units,
                cost_millipaise=entry.cost_millipaise,
                markup_basis_points=entry.markup_basis_points,
                billing_period=entry.billing_period,
                recorded_at=entry.recorded_at,
            )
        )
        self._session.flush()

    def for_period(self, period: str) -> Sequence[UsageEntry]:
        query = (
            self._scoped_select()
            .where(MessagingUsageRow.billing_period == period)
            .order_by(MessagingUsageRow.recorded_at, MessagingUsageRow.id)
        )
        return [_entry(row) for row in self._session.scalars(query)]

    def unpriced_messages(self, start: datetime, end: datetime) -> int:
        params = {"clinic": self.clinic_id, "start": start, "end": end}
        return int(self._session.execute(_UNPRICED, params).scalar_one())

    def unrecorded_messages(self, start: datetime, end: datetime) -> int:
        params = {"clinic": self.clinic_id, "start": start, "end": end}
        return int(self._session.execute(_UNRECORDED, params).scalar_one())


def _aware(value: datetime | None) -> datetime | None:
    return value.astimezone(UTC) if value is not None else None


class SqlAlchemyInvoiceRepository(TenantScopedRepository[InvoiceRow]):
    model = InvoiceRow
    entity_name = "invoice"

    def add(self, invoice: Invoice) -> None:
        self._check_owned(invoice.clinic_id)
        row = InvoiceRow(
            id=invoice.id,
            clinic_id=invoice.clinic_id,
            period=invoice.period,
            plan=invoice.plan.value,
            total_paise=invoice.total_paise,
            unpriced_messages=invoice.unpriced_messages,
            unrecorded_messages=invoice.unrecorded_messages,
            created_at=invoice.created_at,
        )
        _write(row, invoice)
        self._session.add(row)
        self._session.flush()
        self._session.add_all(
            InvoiceLineRow(
                invoice_id=invoice.id,
                position=line.position,
                kind=line.kind.value,
                description=line.description,
                quantity=line.quantity,
                amount_paise=line.amount_paise,
            )
            for line in invoice.lines
        )
        self._session.flush()

    def get(self, invoice_id: UUID, *, for_update: bool = False) -> Invoice | None:
        query = self._scoped_select().where(InvoiceRow.id == invoice_id)
        if for_update:
            query = query.with_for_update().execution_options(populate_existing=True)
        row = self._session.scalars(query).one_or_none()
        return self._invoice(row) if row else None

    def update(self, invoice: Invoice) -> None:
        self._check_owned(invoice.clinic_id)
        row = self._get_row(invoice.id)
        if row is None:
            raise NotFound(self.entity_name)
        _write(row, invoice)
        self._session.flush()

    def for_period(self, period: str) -> Invoice | None:
        query = self._scoped_select().where(
            InvoiceRow.period == period, InvoiceRow.status.in_([s.value for s in OPEN_STATUSES])
        )
        row = self._session.scalars(query).one_or_none()
        return self._invoice(row) if row else None

    def list(self, statuses: Sequence[InvoiceStatus]) -> Sequence[Invoice]:
        query = (
            self._scoped_select()
            .where(InvoiceRow.status.in_([s.value for s in statuses]))
            .order_by(InvoiceRow.period.desc(), InvoiceRow.created_at.desc())
        )
        return [self._invoice(row) for row in self._session.scalars(query)]

    def _lines(self, invoice_id: UUID) -> tuple[InvoiceLine, ...]:
        query = (
            select(InvoiceLineRow)
            .join(InvoiceRow, InvoiceRow.id == InvoiceLineRow.invoice_id)
            .where(InvoiceRow.clinic_id == self.clinic_id, InvoiceRow.id == invoice_id)
            .order_by(InvoiceLineRow.position)
        )
        return tuple(
            InvoiceLine(
                position=r.position,
                kind=LineKind(r.kind),
                description=r.description,
                quantity=r.quantity,
                amount_paise=r.amount_paise,
            )
            for r in self._session.scalars(query)
        )

    def _invoice(self, row: InvoiceRow) -> Invoice:
        return Invoice(
            id=row.id,
            clinic_id=row.clinic_id,
            period=row.period,
            status=InvoiceStatus(row.status),
            plan=Plan(row.plan),
            lines=self._lines(row.id),
            total_paise=row.total_paise,
            unpriced_messages=row.unpriced_messages,
            unrecorded_messages=row.unrecorded_messages,
            created_at=row.created_at.astimezone(UTC),
            updated_at=row.updated_at.astimezone(UTC),
            number=row.number,
            financial_year=row.financial_year,
            seq=row.seq,
            issued_at=_aware(row.issued_at),
            issued_by=row.issued_by,
            paid_at=_aware(row.paid_at),
            paid_by=row.paid_by,
            paid_reference=row.paid_reference,
            voided_at=_aware(row.voided_at),
            voided_by=row.voided_by,
            credit_number=row.credit_number,
            credit_financial_year=row.credit_financial_year,
            credit_seq=row.credit_seq,
            credited_at=_aware(row.credited_at),
            credited_by=row.credited_by,
            credit_reason=row.credit_reason,
        )


def _write(row: InvoiceRow, invoice: Invoice) -> None:
    row.status = invoice.status.value
    row.number = invoice.number
    row.financial_year = invoice.financial_year
    row.seq = invoice.seq
    row.issued_at = invoice.issued_at
    row.issued_by = invoice.issued_by
    row.paid_at = invoice.paid_at
    row.paid_by = invoice.paid_by
    row.paid_reference = invoice.paid_reference
    row.voided_at = invoice.voided_at
    row.voided_by = invoice.voided_by
    row.credit_number = invoice.credit_number
    row.credit_financial_year = invoice.credit_financial_year
    row.credit_seq = invoice.credit_seq
    row.credited_at = invoice.credited_at
    row.credited_by = invoice.credited_by
    row.credit_reason = invoice.credit_reason
    row.updated_at = invoice.updated_at


class SqlAlchemyInvoiceLookup:
    """Reviewed cross-clinic read for ops (ports/invoicing.py ``InvoiceLookup``)."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def clinic_of(self, invoice_id: UUID) -> UUID | None:
        query = select(InvoiceRow.clinic_id).where(InvoiceRow.id == invoice_id)
        return self._session.scalars(query).one_or_none()

    def summaries(
        self, *, period: str | None, statuses: Sequence[InvoiceStatus]
    ) -> Sequence[InvoiceSummary]:
        query = (
            select(InvoiceRow, ClinicRow.name)
            .join(ClinicRow, ClinicRow.id == InvoiceRow.clinic_id)
            .where(InvoiceRow.status.in_([s.value for s in statuses]))
            .order_by(InvoiceRow.period.desc(), ClinicRow.name, InvoiceRow.created_at)
        )
        if period is not None:
            query = query.where(InvoiceRow.period == period)
        return [
            InvoiceSummary(
                invoice_id=row.id,
                clinic_id=row.clinic_id,
                clinic_name=name,
                period=row.period,
                status=InvoiceStatus(row.status),
                plan=Plan(row.plan),
                number=row.number,
                total_paise=row.total_paise,
                unpriced_messages=row.unpriced_messages,
                unrecorded_messages=row.unrecorded_messages,
                issued_at=_aware(row.issued_at),
                paid_at=_aware(row.paid_at),
                credit_number=row.credit_number,
                credited_at=_aware(row.credited_at),
            )
            for row, name in self._session.execute(query)
        ]

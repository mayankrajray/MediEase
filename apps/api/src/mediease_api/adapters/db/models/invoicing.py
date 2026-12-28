"""MediEase's invoices to clinics (M8-P5, migration 0045, docs/DATA_MODEL.md "M8 — Invoicing").

``plan_prices``, ``usage_markups`` and ``invoice_series`` are platform data. ``messaging_usage``
and ``invoices`` are tenant rows, read through their tenant-scoped repositories;
``invoice_lines`` has no clinic of its own and is only read joined to its clinic's invoice.
``messaging_usage`` is append-only (triggers in the migration).
"""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from mediease_api.adapters.db.models.base import Base, TenantOwned, Timestamps, enum_check
from mediease_api.domain.invoicing.invoice import InvoiceStatus, LineKind
from mediease_api.domain.subscriptions.subscription import Plan

_PERIOD = "~ '^[0-9]{4}-(0[1-9]|1[0-2])$'"


class PlanPriceRow(Base):
    __tablename__ = "plan_prices"
    __table_args__ = (
        enum_check("plan", Plan),
        CheckConstraint("monthly_paise >= 0", name="monthly_paise_not_negative"),
    )

    plan: Mapped[str] = mapped_column(Text, primary_key=True)
    effective_from: Mapped[date] = mapped_column(Date, primary_key=True)
    monthly_paise: Mapped[int] = mapped_column(Integer)


class UsageMarkupRow(Base):
    __tablename__ = "usage_markups"
    __table_args__ = (
        CheckConstraint("basis_points BETWEEN 0 AND 10000", name="basis_points_range"),
    )

    effective_from: Mapped[date] = mapped_column(Date, primary_key=True)
    basis_points: Mapped[int] = mapped_column(Integer)


class MessagingUsageRow(TenantOwned, Base):
    """One billable message (rule 1), append-only."""

    __tablename__ = "messaging_usage"
    __table_args__ = (
        # A console message costs nothing, so it never reaches the ledger.
        CheckConstraint("channel IN ('WHATSAPP', 'SMS')", name="channel"),
        CheckConstraint("units >= 1", name="units_positive"),
        CheckConstraint("cost_millipaise > 0", name="cost_positive"),
        CheckConstraint("markup_basis_points BETWEEN 0 AND 10000", name="markup_range"),
        CheckConstraint(f"billing_period {_PERIOD}", name="billing_period_format"),
        Index("ix_messaging_usage_clinic_id_billing_period", "clinic_id", "billing_period"),
    )

    message_id: Mapped[UUID] = mapped_column(ForeignKey("messages.id"), unique=True)
    channel: Mapped[str] = mapped_column(Text)
    category: Mapped[str] = mapped_column(Text)
    units: Mapped[int] = mapped_column(SmallInteger)
    cost_millipaise: Mapped[int] = mapped_column(BigInteger)
    markup_basis_points: Mapped[int] = mapped_column(Integer)
    billing_period: Mapped[str] = mapped_column(Text)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class InvoiceRow(TenantOwned, Timestamps, Base):
    __tablename__ = "invoices"
    __table_args__ = (
        enum_check("status", InvoiceStatus),
        enum_check("plan", Plan),
        CheckConstraint(f"period {_PERIOD}", name="period_format"),
        CheckConstraint(
            "total_paise >= 0 AND unpriced_messages >= 0 AND unrecorded_messages >= 0",
            name="counts_not_negative",
        ),
        # Rule 4: a number exactly once issued, with its year, sequence and time.
        CheckConstraint(
            "(status IN ('ISSUED', 'PAID', 'CANCELLED')) = (number IS NOT NULL)"
            " AND (number IS NULL) = (seq IS NULL)"
            " AND (number IS NULL) = (financial_year IS NULL)"
            " AND (number IS NULL) = (issued_at IS NULL)"
            " AND (number IS NULL) = (issued_by IS NULL)",
            name="numbered_when_issued",
        ),
        # A cancelled invoice keeps the payment it had, if any (Q-CN-2).
        CheckConstraint(
            "(status = 'PAID' OR status = 'CANCELLED' OR paid_at IS NULL)"
            " AND (status <> 'PAID' OR paid_at IS NOT NULL)"
            " AND (paid_at IS NULL) = (paid_by IS NULL)"
            " AND (paid_at IS NULL) = (paid_reference IS NULL)",
            name="paid_shape",
        ),
        CheckConstraint(
            "(status = 'VOID') = (voided_at IS NOT NULL)"
            " AND (voided_at IS NULL) = (voided_by IS NULL)",
            name="void_shape",
        ),
        # Q-CN-1..3: a credit note's number, year, sequence, time, author and reason together.
        CheckConstraint(
            "(status = 'CANCELLED') = (credit_number IS NOT NULL)"
            " AND (credit_number IS NULL) = (credit_seq IS NULL)"
            " AND (credit_number IS NULL) = (credit_financial_year IS NULL)"
            " AND (credit_number IS NULL) = (credited_at IS NULL)"
            " AND (credit_number IS NULL) = (credited_by IS NULL)"
            " AND (credit_number IS NULL) = (credit_reason IS NULL)",
            name="credit_shape",
        ),
        CheckConstraint(
            "credit_reason IS NULL OR char_length(credit_reason) BETWEEN 1 AND 200",
            name="credit_reason_length",
        ),
        # Rule 5: one invoice per clinic and month, apart from void and cancelled ones.
        Index(
            "uq_invoices_clinic_id_period",
            "clinic_id",
            "period",
            unique=True,
            postgresql_where=text("status NOT IN ('VOID', 'CANCELLED')"),
        ),
        Index("uq_invoices_financial_year_seq", "financial_year", "seq", unique=True),
        Index(
            "uq_invoices_credit_financial_year_seq",
            "credit_financial_year",
            "credit_seq",
            unique=True,
        ),
        Index("ix_invoices_period", "period"),
    )

    period: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text)
    plan: Mapped[str] = mapped_column(Text)
    total_paise: Mapped[int] = mapped_column(BigInteger)
    unpriced_messages: Mapped[int] = mapped_column(Integer)
    unrecorded_messages: Mapped[int] = mapped_column(Integer)
    number: Mapped[str | None] = mapped_column(Text, unique=True)
    financial_year: Mapped[str | None] = mapped_column(Text)
    seq: Mapped[int | None] = mapped_column(Integer)
    issued_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    issued_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    paid_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    paid_reference: Mapped[str | None] = mapped_column(Text)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    voided_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    credit_number: Mapped[str | None] = mapped_column(Text, unique=True)
    credit_financial_year: Mapped[str | None] = mapped_column(Text)
    credit_seq: Mapped[int | None] = mapped_column(Integer)
    credited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    credited_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    credit_reason: Mapped[str | None] = mapped_column(Text)


class InvoiceLineRow(Base):
    """A line of an invoice, a snapshot; reached only through its clinic's invoice."""

    __tablename__ = "invoice_lines"
    __table_args__ = (
        enum_check("kind", LineKind),
        CheckConstraint("quantity >= 0 AND amount_paise >= 0", name="amounts_not_negative"),
        CheckConstraint("char_length(description) BETWEEN 1 AND 200", name="description_length"),
    )

    invoice_id: Mapped[UUID] = mapped_column(ForeignKey("invoices.id"), primary_key=True)
    position: Mapped[int] = mapped_column(SmallInteger, primary_key=True)
    kind: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text)
    quantity: Mapped[int] = mapped_column(Integer)
    amount_paise: Mapped[int] = mapped_column(BigInteger)


class InvoiceSeriesRow(Base):
    """Q7: the last number given in each financial year, bumped at issue."""

    __tablename__ = "invoice_series"
    __table_args__ = (CheckConstraint("last_number >= 1", name="last_number_positive"),)

    financial_year: Mapped[str] = mapped_column(Text, primary_key=True)
    last_number: Mapped[int] = mapped_column(Integer)


class CreditNoteSeriesRow(Base):
    """Q-CN-1: the last credit note number given in each financial year, bumped at cancel."""

    __tablename__ = "credit_note_series"
    __table_args__ = (CheckConstraint("last_number >= 1", name="last_number_positive"),)

    financial_year: Mapped[str] = mapped_column(Text, primary_key=True)
    last_number: Mapped[int] = mapped_column(Integer)

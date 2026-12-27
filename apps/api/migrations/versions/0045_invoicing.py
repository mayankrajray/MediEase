"""MediEase's invoices to clinics: prices, markup, usage ledger, invoices (M8-P5)

FR-BIL-WA-02; ADR-0014; design docs/milestones/M8-multi-clinic-whatsapp.md §P5. Expand-only.

- ``plan_prices``: each plan's monthly price from a date, GST included (M8 Q2). Seeded with the
  pilot prices from 1 Jan 2026: Solo ₹2,000, Clinic ₹3,500, Clinic Plus ₹5,000.
- ``usage_markups``: the markup on messaging usage from a date, in basis points (Q4). Seeded
  with 20% from 1 Jan 2026.
- ``messaging_usage``: one row per message whose cost settled above zero; append-only (triggers
  refuse UPDATE, DELETE and TRUNCATE, as ``audit_events``).
- ``invoices`` and ``invoice_lines``: one invoice per clinic and month apart from void ones,
  numbered at issue (Q7).
- ``invoice_series``: the last number given in each financial year.

Revision ID: 0045
Revises: 0044
Create Date: 2026-12-27
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0045"
down_revision: str | None = "0044"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_PERIOD = "~ '^[0-9]{4}-(0[1-9]|1[0-2])$'"
_PLANS = "plan IN ('SOLO', 'CLINIC', 'PLUS')"

_APPEND_ONLY_FUNCTION = """
CREATE OR REPLACE FUNCTION messaging_usage_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION
        'SUB_USAGE_APPEND_ONLY: messaging_usage is append-only (FR-BIL-WA-02); % is not allowed',
        TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$
"""

# Row-level for UPDATE/DELETE, statement-level for TRUNCATE, as audit_events (0004).
_APPEND_ONLY_TRIGGERS = (
    """
    CREATE TRIGGER trg_messaging_usage_no_update_delete
    BEFORE UPDATE OR DELETE ON messaging_usage
    FOR EACH ROW EXECUTE FUNCTION messaging_usage_append_only()
    """,
    """
    CREATE TRIGGER trg_messaging_usage_no_truncate
    BEFORE TRUNCATE ON messaging_usage
    FOR EACH STATEMENT EXECUTE FUNCTION messaging_usage_append_only()
    """,
)


def upgrade() -> None:
    t = "plan_prices"
    op.create_table(
        t,
        sa.Column("plan", sa.Text(), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("monthly_paise", sa.Integer(), nullable=False),
        sa.CheckConstraint(_PLANS, name=op.f(f"ck_{t}_plan")),
        sa.CheckConstraint("monthly_paise >= 0", name=op.f(f"ck_{t}_monthly_paise_not_negative")),
        sa.PrimaryKeyConstraint("plan", "effective_from", name=op.f(f"pk_{t}")),
    )
    op.execute(
        "INSERT INTO plan_prices (plan, effective_from, monthly_paise) VALUES"
        " ('SOLO', '2026-01-01', 200000),"
        " ('CLINIC', '2026-01-01', 350000),"
        " ('PLUS', '2026-01-01', 500000)"
    )

    t = "usage_markups"
    op.create_table(
        t,
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("basis_points", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "basis_points BETWEEN 0 AND 10000", name=op.f(f"ck_{t}_basis_points_range")
        ),
        sa.PrimaryKeyConstraint("effective_from", name=op.f(f"pk_{t}")),
    )
    op.execute(
        "INSERT INTO usage_markups (effective_from, basis_points) VALUES ('2026-01-01', 2000)"
    )

    t = "messaging_usage"
    op.create_table(
        t,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("clinic_id", sa.Uuid(), nullable=False),
        sa.Column("message_id", sa.Uuid(), nullable=False),
        sa.Column("channel", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("units", sa.SmallInteger(), nullable=False),
        sa.Column("cost_millipaise", sa.BigInteger(), nullable=False),
        sa.Column("markup_basis_points", sa.Integer(), nullable=False),
        sa.Column("billing_period", sa.Text(), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("channel IN ('WHATSAPP', 'SMS')", name=op.f(f"ck_{t}_channel")),
        sa.CheckConstraint("units >= 1", name=op.f(f"ck_{t}_units_positive")),
        sa.CheckConstraint("cost_millipaise > 0", name=op.f(f"ck_{t}_cost_positive")),
        sa.CheckConstraint(
            "markup_basis_points BETWEEN 0 AND 10000", name=op.f(f"ck_{t}_markup_range")
        ),
        sa.CheckConstraint(f"billing_period {_PERIOD}", name=op.f(f"ck_{t}_billing_period_format")),
        sa.ForeignKeyConstraint(
            ["clinic_id"], ["clinics.id"], name=op.f(f"fk_{t}_clinic_id_clinics")
        ),
        sa.ForeignKeyConstraint(
            ["message_id"], ["messages.id"], name=op.f(f"fk_{t}_message_id_messages")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("message_id", name=op.f(f"uq_{t}_message_id")),
    )
    op.create_index(
        "ix_messaging_usage_clinic_id_billing_period", t, ["clinic_id", "billing_period"]
    )
    op.execute(_APPEND_ONLY_FUNCTION)
    for trigger in _APPEND_ONLY_TRIGGERS:
        op.execute(trigger)

    t = "invoices"
    op.create_table(
        t,
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("clinic_id", sa.Uuid(), nullable=False),
        sa.Column("period", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("plan", sa.Text(), nullable=False),
        sa.Column("total_paise", sa.BigInteger(), nullable=False),
        sa.Column("unpriced_messages", sa.Integer(), nullable=False),
        sa.Column("unrecorded_messages", sa.Integer(), nullable=False),
        sa.Column("number", sa.Text(), nullable=True),
        sa.Column("financial_year", sa.Text(), nullable=True),
        sa.Column("seq", sa.Integer(), nullable=True),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("issued_by", sa.Uuid(), nullable=True),
        sa.Column("paid_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paid_by", sa.Uuid(), nullable=True),
        sa.Column("paid_reference", sa.Text(), nullable=True),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("voided_by", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('DRAFT', 'ISSUED', 'PAID', 'VOID')", name=op.f(f"ck_{t}_status")
        ),
        sa.CheckConstraint(_PLANS, name=op.f(f"ck_{t}_plan")),
        sa.CheckConstraint(f"period {_PERIOD}", name=op.f(f"ck_{t}_period_format")),
        sa.CheckConstraint(
            "total_paise >= 0 AND unpriced_messages >= 0 AND unrecorded_messages >= 0",
            name=op.f(f"ck_{t}_counts_not_negative"),
        ),
        sa.CheckConstraint(
            "(status IN ('ISSUED', 'PAID')) = (number IS NOT NULL)"
            " AND (number IS NULL) = (seq IS NULL)"
            " AND (number IS NULL) = (financial_year IS NULL)"
            " AND (number IS NULL) = (issued_at IS NULL)"
            " AND (number IS NULL) = (issued_by IS NULL)",
            name=op.f(f"ck_{t}_numbered_when_issued"),
        ),
        sa.CheckConstraint(
            "(status = 'PAID') = (paid_at IS NOT NULL)"
            " AND (paid_at IS NULL) = (paid_by IS NULL)"
            " AND (paid_at IS NULL) = (paid_reference IS NULL)",
            name=op.f(f"ck_{t}_paid_shape"),
        ),
        sa.CheckConstraint(
            "(status = 'VOID') = (voided_at IS NOT NULL)"
            " AND (voided_at IS NULL) = (voided_by IS NULL)",
            name=op.f(f"ck_{t}_void_shape"),
        ),
        sa.ForeignKeyConstraint(
            ["clinic_id"], ["clinics.id"], name=op.f(f"fk_{t}_clinic_id_clinics")
        ),
        sa.ForeignKeyConstraint(["issued_by"], ["users.id"], name=op.f(f"fk_{t}_issued_by_users")),
        sa.ForeignKeyConstraint(["paid_by"], ["users.id"], name=op.f(f"fk_{t}_paid_by_users")),
        sa.ForeignKeyConstraint(["voided_by"], ["users.id"], name=op.f(f"fk_{t}_voided_by_users")),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{t}")),
        sa.UniqueConstraint("number", name=op.f(f"uq_{t}_number")),
    )
    op.create_index(
        "uq_invoices_clinic_id_period",
        t,
        ["clinic_id", "period"],
        unique=True,
        postgresql_where=sa.text("status <> 'VOID'"),
    )
    op.create_index("uq_invoices_financial_year_seq", t, ["financial_year", "seq"], unique=True)
    op.create_index("ix_invoices_period", t, ["period"])

    t = "invoice_lines"
    op.create_table(
        t,
        sa.Column("invoice_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("amount_paise", sa.BigInteger(), nullable=False),
        sa.CheckConstraint(
            "kind IN ('SUBSCRIPTION', 'WHATSAPP', 'SMS', 'MARKUP')", name=op.f(f"ck_{t}_kind")
        ),
        sa.CheckConstraint(
            "quantity >= 0 AND amount_paise >= 0", name=op.f(f"ck_{t}_amounts_not_negative")
        ),
        sa.CheckConstraint(
            "char_length(description) BETWEEN 1 AND 200", name=op.f(f"ck_{t}_description_length")
        ),
        sa.ForeignKeyConstraint(
            ["invoice_id"], ["invoices.id"], name=op.f(f"fk_{t}_invoice_id_invoices")
        ),
        sa.PrimaryKeyConstraint("invoice_id", "position", name=op.f(f"pk_{t}")),
    )

    t = "invoice_series"
    op.create_table(
        t,
        sa.Column("financial_year", sa.Text(), nullable=False),
        sa.Column("last_number", sa.Integer(), nullable=False),
        sa.CheckConstraint("last_number >= 1", name=op.f(f"ck_{t}_last_number_positive")),
        sa.PrimaryKeyConstraint("financial_year", name=op.f(f"pk_{t}")),
    )


def downgrade() -> None:
    op.drop_table("invoice_series")
    op.drop_table("invoice_lines")
    op.drop_table("invoices")
    op.drop_table("messaging_usage")
    op.execute("DROP FUNCTION messaging_usage_append_only()")
    op.drop_table("usage_markups")
    op.drop_table("plan_prices")

"""MediEase's invoices to clinics (M8-P5; FR-BIL-WA-02; M8 Q2, Q4, Q5, Q7, Q8)."""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest

from mediease_api.domain.invoicing.invoice import (
    Invoice,
    InvoiceLine,
    InvoiceNotCancellable,
    InvoiceNotDraft,
    InvoiceNotIssued,
    InvoiceStatus,
    LineKind,
    financial_year,
    format_credit_number,
    format_number,
)
from mediease_api.domain.invoicing.rates import Markup, PlanPrice, RateBook
from mediease_api.domain.invoicing.usage import (
    UsageEntry,
    billing_period,
    period_bounds,
    previous_period,
)
from mediease_api.domain.messaging.message import Channel
from mediease_api.domain.shared.errors import InvalidValue
from mediease_api.domain.subscriptions.subscription import Plan
from tests.builders import new_id

NOW = datetime(2026, 12, 27, 6, 0, tzinfo=UTC)
LATER = datetime(2026, 12, 28, 6, 0, tzinfo=UTC)


def test_q2_q4_prices_and_markup_apply_from_their_dates() -> None:
    book = RateBook(
        [
            PlanPrice(Plan.SOLO, date(2026, 1, 1), 200_000),
            PlanPrice(Plan.SOLO, date(2027, 4, 1), 250_000),
            PlanPrice(Plan.PLUS, date(2026, 1, 1), 500_000),
        ],
        [Markup(date(2026, 1, 1), 2_000), Markup(date(2027, 1, 1), 1_500)],
    )
    assert book.monthly_paise(Plan.SOLO, date(2027, 3, 31)) == 200_000
    assert book.monthly_paise(Plan.SOLO, date(2027, 4, 1)) == 250_000
    assert book.monthly_paise(Plan.CLINIC, date(2027, 4, 1)) is None
    assert book.monthly_paise(Plan.PLUS, date(2025, 12, 31)) is None
    assert book.markup_basis_points(date(2026, 12, 31)) == 2_000
    assert book.markup_basis_points(date(2027, 1, 1)) == 1_500
    assert book.markup_basis_points(date(2025, 1, 1)) == 0


def test_rates_refuse_impossible_values() -> None:
    with pytest.raises(InvalidValue):
        PlanPrice(Plan.SOLO, date(2026, 1, 1), -1)
    with pytest.raises(InvalidValue):
        Markup(date(2026, 1, 1), 10_001)


def test_rule_1_the_billing_period_is_the_clinics_month() -> None:
    # 20:00 UTC on 31 Dec is already 1 Jan in Kolkata.
    late = datetime(2026, 12, 31, 20, 0, tzinfo=UTC)
    assert billing_period(late, "Asia/Kolkata") == "2027-01"
    assert billing_period(late, "UTC") == "2026-12"
    assert period_bounds("2026-12") == (date(2026, 12, 1), date(2027, 1, 1))
    assert period_bounds("2027-02") == (date(2027, 2, 1), date(2027, 3, 1))
    assert previous_period("2027-01") == "2026-12"
    assert previous_period("2026-12") == "2026-11"
    for bad in ("2026-13", "2026-1", "26-12", "december"):
        with pytest.raises(InvalidValue):
            period_bounds(bad)


def _entry(**changes: object) -> UsageEntry:
    fields: dict[str, object] = {
        "id": new_id(),
        "clinic_id": new_id(),
        "message_id": new_id(),
        "channel": Channel.WHATSAPP,
        "category": "utility",
        "units": 1,
        "cost_millipaise": 11_500,
        "markup_basis_points": 2_000,
        "billing_period": "2026-12",
        "recorded_at": NOW,
    }
    fields.update(changes)
    return UsageEntry(**fields)  # type: ignore[arg-type]


def test_rule_1_a_ledger_entry_is_a_billed_message() -> None:
    assert _entry().cost_millipaise == 11_500
    for bad in (
        {"cost_millipaise": 0},
        {"units": 0},
        {"channel": Channel.CONSOLE},
        {"billing_period": "2026-00"},
    ):
        with pytest.raises(InvalidValue):
            _entry(**bad)


def test_q7_numbers_follow_the_indian_financial_year() -> None:
    assert financial_year(date(2026, 12, 27)) == "2026-27"
    assert financial_year(date(2027, 3, 31)) == "2026-27"
    assert financial_year(date(2027, 4, 1)) == "2027-28"
    assert financial_year(date(2099, 4, 1)) == "2099-00"
    assert format_number("2026-27", 1) == "ME/2026-27/0001"
    assert format_number("2026-27", 12345) == "ME/2026-27/12345"


def _draft() -> Invoice:
    return Invoice.draft(
        id=new_id(),
        clinic_id=new_id(),
        period="2026-11",
        plan=Plan.CLINIC,
        lines=(
            InvoiceLine(1, LineKind.SUBSCRIPTION, "Clinic plan, November 2026", 1, 350_000),
            InvoiceLine(2, LineKind.WHATSAPP, "WhatsApp messages", 40, 460),
            InvoiceLine(3, LineKind.MARKUP, "MediEase markup on messages (20%)", 1, 92),
        ),
        unpriced_messages=0,
        unrecorded_messages=0,
        now=NOW,
    )


def test_rule_4_issuing_numbers_and_freezes_a_draft() -> None:
    invoice = _draft()
    assert (invoice.status, invoice.total_paise, invoice.number) == (
        InvoiceStatus.DRAFT,
        350_552,
        None,
    )
    by = new_id()
    invoice.issue(seq=7, by=by, now=LATER)
    assert (invoice.status, invoice.number, invoice.financial_year, invoice.seq) == (
        InvoiceStatus.ISSUED,
        "ME/2026-27/0007",
        "2026-27",
        7,
    )
    assert (invoice.issued_by, invoice.issued_at) == (by, LATER)
    with pytest.raises(InvoiceNotDraft):
        invoice.issue(seq=8, by=by, now=LATER)
    with pytest.raises(InvoiceNotDraft):
        invoice.void(by=by, now=LATER)


def test_rule_5_paid_with_the_upi_reference_once_issued() -> None:
    invoice = _draft()
    by = new_id()
    with pytest.raises(InvoiceNotIssued):
        invoice.mark_paid(reference="UPI123", by=by, now=LATER)
    invoice.issue(seq=1, by=by, now=LATER)
    for bad in ("", "   ", "x" * 101):
        with pytest.raises(InvalidValue):
            invoice.mark_paid(reference=bad, by=by, now=LATER)
    invoice.mark_paid(reference="  UPI-4021-7788 ", by=by, now=LATER)
    assert (invoice.status, invoice.paid_reference, invoice.paid_by) == (
        InvoiceStatus.PAID,
        "UPI-4021-7788",
        by,
    )
    with pytest.raises(InvoiceNotIssued):
        invoice.mark_paid(reference="again", by=by, now=LATER)


def test_rule_5_only_a_draft_is_voided_and_an_invoice_needs_a_line() -> None:
    invoice = _draft()
    by = new_id()
    invoice.void(by=by, now=LATER)
    assert (invoice.status, invoice.voided_by, invoice.voided_at) == (InvoiceStatus.VOID, by, LATER)
    with pytest.raises(InvalidValue):
        Invoice.draft(
            id=new_id(),
            clinic_id=new_id(),
            period="2026-11",
            plan=Plan.SOLO,
            lines=(),
            unpriced_messages=0,
            unrecorded_messages=0,
            now=NOW,
        )
    with pytest.raises(InvalidValue):
        InvoiceLine(1, LineKind.SMS, "SMS", 1, -1)


def test_q_cn_1_credit_notes_have_their_own_series() -> None:
    assert format_credit_number("2026-27", 1) == "ME/CN/2026-27/0001"


@pytest.mark.parametrize("paid", [False, True])
def test_q_cn_2_3_a_credit_note_cancels_an_issued_or_paid_invoice_in_full(paid: bool) -> None:
    invoice = _draft()
    by = new_id()
    invoice.issue(seq=4, by=by, now=NOW)
    if paid:
        invoice.mark_paid(reference="UPI-1", by=by, now=NOW)
    invoice.cancel(seq=1, reason="  Charged on the\nwrong plan ", by=by, now=LATER)
    assert invoice.status is InvoiceStatus.CANCELLED
    assert (invoice.credit_number, invoice.credit_reason) == (
        "ME/CN/2026-27/0001",
        "Charged on the wrong plan",
    )
    assert (invoice.credited_by, invoice.credited_at) == (by, LATER)
    # The invoice itself is unchanged: its number, lines, total and payment stay.
    assert invoice.number == "ME/2026-27/0004" and invoice.total_paise > 0
    assert (invoice.paid_reference is not None) is paid
    with pytest.raises(InvoiceNotCancellable):
        invoice.cancel(seq=2, reason="again", by=by, now=LATER)


def test_q_cn_a_draft_is_voided_not_credited_and_a_reason_is_needed() -> None:
    invoice = _draft()
    with pytest.raises(InvoiceNotCancellable):
        invoice.cancel(seq=1, reason="no", by=new_id(), now=NOW)
    invoice.issue(seq=1, by=new_id(), now=NOW)
    for reason in ("   ", "x" * 201):
        with pytest.raises(InvalidValue):
            invoice.cancel(seq=1, reason=reason, by=new_id(), now=NOW)
    assert invoice.status is InvoiceStatus.ISSUED

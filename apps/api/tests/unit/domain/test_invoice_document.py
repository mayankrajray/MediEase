"""Every word of MediEase's invoice PDF (M8-P6; Q5, Q-P6-1, Q-P6-4)."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from mediease_api.domain.invoicing.document import (
    DRAFT_MARK,
    GST_NOTE,
    Seller,
    build_credit_note_document,
    build_invoice_document,
    credit_note_object_key,
    invoice_object_key,
)
from mediease_api.domain.invoicing.invoice import (
    Invoice,
    InvoiceLine,
    InvoiceNotCancellable,
    InvoiceNotIssued,
    InvoiceStatus,
    LineKind,
)
from mediease_api.domain.subscriptions.subscription import Plan
from tests.builders import a_clinic, new_id

NOW = datetime(2027, 1, 2, 6, 0, tzinfo=UTC)
SELLER = Seller("MediEase", "1 Sample Road, Sample City", "billing@mediease.example", "me@upi")


def _invoice() -> Invoice:
    return Invoice.draft(
        id=new_id(),
        clinic_id=new_id(),
        period="2026-12",
        plan=Plan.SOLO,
        lines=(
            InvoiceLine(1, LineKind.SUBSCRIPTION, "Solo plan, December 2026", 31, 200_000),
            InvoiceLine(2, LineKind.WHATSAPP, "WhatsApp messages", 4, 46),
        ),
        unpriced_messages=0,
        unrecorded_messages=0,
        now=NOW,
    )


def test_q5_an_issued_invoice_names_both_parties_and_shows_no_tax_line() -> None:
    clinic = a_clinic(address_line="2 Sample Lane")
    invoice = _invoice()
    invoice.issue(seq=3, by=new_id(), now=NOW)
    doc = build_invoice_document(invoice, clinic, SELLER)
    assert doc.title == "Invoice ME/2026-27/0003" and doc.draft_mark is None
    assert (doc.seller_name, doc.seller_lines) == (
        "MediEase",
        ("1 Sample Road, Sample City", "billing@mediease.example"),
    )
    assert doc.clinic_name == clinic.name and doc.clinic_lines[0] == "2 Sample Lane"
    assert doc.facts == (
        ("Number", "ME/2026-27/0003"),
        ("For", "December 2026"),
        ("Issued", "2 Jan 2027"),
    )
    assert [(line.description, line.amount) for line in doc.lines] == [
        ("Solo plan, December 2026", "₹2,000.00"),
        ("WhatsApp messages", "₹0.46"),
    ]
    assert doc.total == "₹2,000.46"
    assert doc.notes == (GST_NOTE, "Pay by UPI to me@upi and keep the reference.")
    assert not any("GST" in line.description for line in doc.lines)


def test_q_p6_4_a_paid_invoice_says_when_and_with_which_reference() -> None:
    invoice = _invoice()
    invoice.issue(seq=1, by=new_id(), now=NOW)
    invoice.mark_paid(reference="UPI-4021", by=new_id(), now=NOW)
    doc = build_invoice_document(invoice, a_clinic(), SELLER)
    assert doc.notes == (GST_NOTE, "Paid on 2 Jan 2027, UPI ref UPI-4021.")


def test_q_p6_1_unset_details_are_left_off_and_a_draft_is_marked() -> None:
    doc = build_invoice_document(_invoice(), a_clinic(), Seller("MediEase"))
    assert (doc.title, doc.draft_mark, doc.seller_lines) == ("Invoice", DRAFT_MARK, ())
    assert doc.facts == (("For", "December 2026"),)
    assert doc.notes == (GST_NOTE,)  # no UPI ID set: no "Pay by UPI" line


def test_q_p6_3_a_void_invoice_has_no_pdf_and_each_state_its_own_file() -> None:
    invoice = _invoice()
    invoice.void(by=new_id(), now=NOW)
    with pytest.raises(InvoiceNotIssued):
        build_invoice_document(invoice, a_clinic(), SELLER)
    issued = invoice_object_key(invoice.clinic_id, invoice.id, InvoiceStatus.ISSUED)
    paid = invoice_object_key(invoice.clinic_id, invoice.id, InvoiceStatus.PAID)
    assert issued.endswith("/issued.pdf") and paid.endswith("/paid.pdf") and issued != paid


LATER = datetime(2027, 1, 5, 6, 0, tzinfo=UTC)


@pytest.mark.parametrize("paid", [False, True])
def test_q_cn_6_the_credit_note_names_the_invoice_its_lines_and_the_reason(paid: bool) -> None:
    clinic = a_clinic()
    invoice = _invoice()
    invoice.issue(seq=3, by=new_id(), now=NOW)
    if paid:
        invoice.mark_paid(reference="UPI-77", by=new_id(), now=NOW)
    with pytest.raises(InvoiceNotCancellable):
        build_credit_note_document(invoice, clinic, SELLER)
    invoice.cancel(seq=1, reason="Charged on the wrong plan", by=new_id(), now=LATER)
    doc = build_credit_note_document(invoice, clinic, SELLER)
    assert (doc.title, doc.heading, doc.party_label, doc.total_label) == (
        "Credit note ME/CN/2026-27/0001",
        "Credit note",
        "Credited to",
        "Total credited",
    )
    assert doc.facts == (
        ("Number", "ME/CN/2026-27/0001"),
        ("Cancels", "ME/2026-27/0003"),
        ("For", "December 2026"),
        ("Issued", "5 Jan 2027"),
    )
    assert len(doc.lines) == 2 and doc.total == "\u20b92,000.46"
    assert doc.notes[:3] == (
        GST_NOTE,
        "Cancels invoice ME/2026-27/0003 of 2 Jan 2027 in full.",
        "Reason: Charged on the wrong plan",
    )
    if paid:
        assert doc.notes[3] == (
            "The invoice was paid on 2 Jan 2027, UPI ref UPI-77. MediEase settles the amount"
            " with the clinic."
        )
    else:
        assert doc.notes[3] == "Nothing is owed for the cancelled invoice."
    # The cancelled invoice's own PDF says so, and no longer asks to be paid.
    own = build_invoice_document(invoice, clinic, SELLER)
    assert own.heading == "Invoice"
    assert own.notes[-1] == "Cancelled in full by credit note ME/CN/2026-27/0001 on 5 Jan 2027."
    assert not any(note.startswith("Pay by UPI") for note in own.notes)
    assert credit_note_object_key(invoice.clinic_id, invoice.id).endswith("/credit-note.pdf")
    assert invoice_object_key(invoice.clinic_id, invoice.id, invoice.status).endswith(
        "/cancelled.pdf"
    )

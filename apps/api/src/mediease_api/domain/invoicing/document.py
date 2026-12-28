"""Every word of MediEase's invoice PDF, decided before layout (M8-P6; Q5, Q-P6-1, Q-P6-4).

"Invoice", not "Tax invoice": MediEase has no GSTIN yet, so prices include GST and there is no
tax line (Q5). The seller's details come from settings and an empty one is left off (Q-P6-1). A
paid invoice says when and with which UPI reference (Q-P6-4). A draft is a preview for ops,
marked as not issued and never kept. The PDF adapter only lays this out.

A cancelled invoice's PDF says which credit note cancelled it. The credit note (Q-CN-6) has the
same layout: its number, the invoice it cancels, the month, both parties, the cancelled lines and
the total credited, the reason, and for a paid invoice that the payment is settled with the
clinic.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from mediease_api.domain.billing.receipt import PAGE_LABEL, format_rupees
from mediease_api.domain.clinics.clinic import Clinic, PaperSize
from mediease_api.domain.invoicing.draft import month_name
from mediease_api.domain.invoicing.invoice import (
    Invoice,
    InvoiceNotCancellable,
    InvoiceNotIssued,
    InvoiceStatus,
)
from mediease_api.domain.patients.patient import Language
from mediease_api.domain.prescriptions.document import format_date, format_phone
from mediease_api.domain.shared.time import local_date

GST_NOTE = "Prices include GST."
FOOTER = "MediEase invoice. Keep it for your records."
CREDIT_FOOTER = "MediEase credit note. Keep it for your records."
DRAFT_MARK = "Draft \N{EM DASH} not issued"


@dataclass(frozen=True, slots=True)
class Seller:
    """MediEase as the invoice names it (settings ``INVOICE_*``)."""

    name: str
    address: str = ""
    email: str = ""
    upi_id: str = ""


DEFAULT_SELLER = Seller(name="MediEase")


@dataclass(frozen=True, slots=True)
class InvoiceDocLine:
    description: str
    quantity: str
    amount: str


@dataclass(frozen=True, slots=True)
class InvoiceDocument:
    # Read by the shared page stylesheet (adapters/pdf/assets/page.css.j2).
    language: Language
    paper_size: PaperSize
    footer: str
    page_label: tuple[str, str, str]
    title: str
    draft_mark: str | None
    seller_name: str
    seller_lines: tuple[str, ...]
    clinic_name: str
    clinic_lines: tuple[str, ...]
    facts: tuple[tuple[str, str], ...]
    lines: tuple[InvoiceDocLine, ...]
    total: str
    notes: tuple[str, ...]
    heading: str = "Invoice"
    party_label: str = "Billed to"
    total_label: str = "Total"


def invoice_object_key(clinic_id: UUID, invoice_id: UUID, status: InvoiceStatus) -> str:
    """Q-P6-3: one stored file for each state an owner can see (issued, then paid)."""
    return f"invoice/{clinic_id}/{invoice_id}/{status.value.lower()}.pdf"


def credit_note_object_key(clinic_id: UUID, invoice_id: UUID) -> str:
    """Q-CN-6: the credit note never changes, so one stored file."""
    return f"invoice/{clinic_id}/{invoice_id}/credit-note.pdf"


def _day(instant: datetime, clinic: Clinic) -> str:
    return format_date(local_date(instant, clinic.timezone), Language.EN)


def _clinic_lines(clinic: Clinic) -> tuple[str, ...]:
    return tuple(
        line
        for line in (
            clinic.address_line,
            ", ".join(p for p in (clinic.city, clinic.state, clinic.pincode) if p) or None,
            f"Phone {format_phone(clinic.phone.e164)}" if clinic.phone else None,
        )
        if line
    )


def _doc_lines(invoice: Invoice) -> tuple[InvoiceDocLine, ...]:
    return tuple(
        InvoiceDocLine(line.description, str(line.quantity), format_rupees(line.amount_paise))
        for line in invoice.lines
    )


def build_invoice_document(invoice: Invoice, clinic: Clinic, seller: Seller) -> InvoiceDocument:
    if invoice.status is InvoiceStatus.VOID:
        raise InvoiceNotIssued()
    draft = invoice.status is InvoiceStatus.DRAFT
    facts: list[tuple[str, str]] = [("For", month_name(invoice.period))]
    if invoice.number is not None:
        facts.insert(0, ("Number", invoice.number))
    if invoice.issued_at is not None:
        facts.append(
            ("Issued", format_date(local_date(invoice.issued_at, clinic.timezone), Language.EN))
        )
    notes = [GST_NOTE]
    if invoice.paid_at is not None:
        notes.append(f"Paid on {_day(invoice.paid_at, clinic)}, UPI ref {invoice.paid_reference}.")
    elif seller.upi_id and invoice.status is not InvoiceStatus.CANCELLED:
        notes.append(f"Pay by UPI to {seller.upi_id} and keep the reference.")
    if invoice.status is InvoiceStatus.CANCELLED and invoice.credited_at is not None:
        notes.append(
            f"Cancelled in full by credit note {invoice.credit_number}"
            f" on {_day(invoice.credited_at, clinic)}."
        )
    clinic_lines = _clinic_lines(clinic)
    return InvoiceDocument(
        language=Language.EN,
        paper_size=PaperSize.A4,
        footer=FOOTER,
        page_label=PAGE_LABEL,
        title=f"Invoice {invoice.number}" if invoice.number else "Invoice",
        draft_mark=DRAFT_MARK if draft else None,
        seller_name=seller.name,
        seller_lines=tuple(line for line in (seller.address, seller.email) if line),
        clinic_name=clinic.name,
        clinic_lines=clinic_lines,
        facts=tuple(facts),
        lines=_doc_lines(invoice),
        total=format_rupees(invoice.total_paise),
        notes=tuple(notes),
    )


def build_credit_note_document(invoice: Invoice, clinic: Clinic, seller: Seller) -> InvoiceDocument:
    """Q-CN-6: the credit note of a cancelled invoice."""
    if invoice.status is not InvoiceStatus.CANCELLED or invoice.credited_at is None:
        raise InvoiceNotCancellable()
    assert invoice.number is not None and invoice.issued_at is not None
    notes = [
        GST_NOTE,
        f"Cancels invoice {invoice.number} of {_day(invoice.issued_at, clinic)} in full.",
        f"Reason: {invoice.credit_reason}",
    ]
    if invoice.paid_at is not None:
        notes.append(
            f"The invoice was paid on {_day(invoice.paid_at, clinic)}, UPI ref"
            f" {invoice.paid_reference}. MediEase settles the amount with the clinic."
        )
    else:
        notes.append("Nothing is owed for the cancelled invoice.")
    return InvoiceDocument(
        language=Language.EN,
        paper_size=PaperSize.A4,
        footer=CREDIT_FOOTER,
        page_label=PAGE_LABEL,
        title=f"Credit note {invoice.credit_number}",
        draft_mark=None,
        seller_name=seller.name,
        seller_lines=tuple(line for line in (seller.address, seller.email) if line),
        clinic_name=clinic.name,
        clinic_lines=_clinic_lines(clinic),
        facts=(
            ("Number", invoice.credit_number or ""),
            ("Cancels", invoice.number),
            ("For", month_name(invoice.period)),
            ("Issued", _day(invoice.credited_at, clinic)),
        ),
        lines=_doc_lines(invoice),
        total=format_rupees(invoice.total_paise),
        notes=tuple(notes),
        heading="Credit note",
        party_label="Credited to",
        total_label="Total credited",
    )

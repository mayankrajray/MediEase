"""Every word of MediEase's invoice PDF, decided before layout (M8-P6; Q5, Q-P6-1, Q-P6-4).

"Invoice", not "Tax invoice": MediEase has no GSTIN yet, so prices include GST and there is no
tax line (Q5). The seller's details come from settings and an empty one is left off (Q-P6-1). A
paid invoice says when and with which UPI reference (Q-P6-4). A draft is a preview for ops,
marked as not issued and never kept. The PDF adapter only lays this out.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

from mediease_api.domain.billing.receipt import PAGE_LABEL, format_rupees
from mediease_api.domain.clinics.clinic import Clinic, PaperSize
from mediease_api.domain.invoicing.draft import month_name
from mediease_api.domain.invoicing.invoice import Invoice, InvoiceNotIssued, InvoiceStatus
from mediease_api.domain.patients.patient import Language
from mediease_api.domain.prescriptions.document import format_date, format_phone
from mediease_api.domain.shared.time import local_date

GST_NOTE = "Prices include GST."
FOOTER = "MediEase invoice. Keep it for your records."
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


def invoice_object_key(clinic_id: UUID, invoice_id: UUID, status: InvoiceStatus) -> str:
    """Q-P6-3: one stored file for each state an owner can see (issued, then paid)."""
    return f"invoice/{clinic_id}/{invoice_id}/{status.value.lower()}.pdf"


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
    if invoice.status is InvoiceStatus.PAID and invoice.paid_at is not None:
        paid_on = format_date(local_date(invoice.paid_at, clinic.timezone), Language.EN)
        notes.append(f"Paid on {paid_on}, UPI ref {invoice.paid_reference}.")
    elif seller.upi_id:
        notes.append(f"Pay by UPI to {seller.upi_id} and keep the reference.")
    clinic_lines = tuple(
        line
        for line in (
            clinic.address_line,
            ", ".join(p for p in (clinic.city, clinic.state, clinic.pincode) if p) or None,
            f"Phone {format_phone(clinic.phone.e164)}" if clinic.phone else None,
        )
        if line
    )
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
        lines=tuple(
            InvoiceDocLine(line.description, str(line.quantity), format_rupees(line.amount_paise))
            for line in invoice.lines
        ),
        total=format_rupees(invoice.total_paise),
        notes=tuple(notes),
    )

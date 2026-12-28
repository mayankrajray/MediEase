"""The invoice PDF (M8-P6; Q-P6-3).

Rendered once for each state an owner can see (issued, then paid) and kept, as receipts are
(ADR-0012), so two downloads of one state are the same file. The row lock makes two first
downloads render once. A draft is a preview for ops only: rendered each time, marked as not
issued, never kept. A void invoice has no PDF. A cancelled invoice has two: the invoice, saying
which credit note cancelled it, and the credit note (Q-CN-6), each rendered once and kept.
"""

from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

import structlog

from mediease_api.application.context import RequestContext
from mediease_api.application.invoicing.manage import OWNER_STATUSES, load_invoice
from mediease_api.application.scheduling.schedules import load_clinic
from mediease_api.domain.invoicing.document import (
    InvoiceDocument,
    Seller,
    build_credit_note_document,
    build_invoice_document,
    credit_note_object_key,
    invoice_object_key,
)
from mediease_api.domain.invoicing.invoice import Invoice, InvoiceStatus
from mediease_api.domain.prescriptions.errors import PdfFailed
from mediease_api.domain.shared.errors import NotFound
from mediease_api.ports.pdf import PdfRendererPort
from mediease_api.ports.storage import BlobStoragePort
from mediease_api.ports.unit_of_work import UnitOfWork

logger = structlog.get_logger(__name__)

PDF_CONTENT_TYPE = "application/pdf"


@dataclass(frozen=True, slots=True)
class InvoicePdf:
    data: bytes
    filename: str


def _filename(invoice: Invoice, *, credit: bool = False) -> str:
    if credit and invoice.credit_number is not None:
        return f"credit-note-{invoice.credit_number.replace('/', '-')}.pdf"
    if invoice.number is None:
        return f"invoice-draft-{invoice.period}.pdf"
    return f"invoice-{invoice.number.replace('/', '-')}.pdf"


class InvoiceFiles:
    def __init__(
        self, *, renderer: PdfRendererPort, storage: BlobStoragePort, seller: Seller
    ) -> None:
        self._renderer = renderer
        self._storage = storage
        self._seller = seller

    def file_for(self, uow: UnitOfWork, invoice: Invoice, *, credit: bool = False) -> InvoicePdf:
        if credit and invoice.status is not InvoiceStatus.CANCELLED:
            raise NotFound("credit_note")
        if invoice.status is InvoiceStatus.DRAFT:
            return InvoicePdf(self._render(uow, invoice), _filename(invoice))

        def key_of(found: Invoice) -> str:
            if credit:
                return credit_note_object_key(found.clinic_id, found.id)
            return invoice_object_key(found.clinic_id, found.id, found.status)

        key = key_of(invoice)
        data = self._storage.get(key)
        if data is None:
            # Two first downloads make one file: the second waits here, then finds it stored.
            locked = uow.tenant(invoice.clinic_id).invoices.get(invoice.id, for_update=True)
            assert locked is not None
            invoice = locked
            key = key_of(invoice)
            data = self._storage.get(key)
        if data is None:
            data = self._render(uow, invoice, credit=credit)
            try:
                if not self._storage.put(key, data, content_type=PDF_CONTENT_TYPE):
                    kept = self._storage.get(key)
                    assert kept is not None
                    data = kept
            except Exception:
                logger.exception("invoice.pdf_failed", stage="store", invoice_id=str(invoice.id))
                raise PdfFailed("store") from None
            logger.info(
                "invoice.pdf_rendered", invoice_id=str(invoice.id), credit=credit, bytes=len(data)
            )
        return InvoicePdf(data, _filename(invoice, credit=credit))

    def _render(self, uow: UnitOfWork, invoice: Invoice, *, credit: bool = False) -> bytes:
        clinic = load_clinic(uow, invoice.clinic_id)
        document: InvoiceDocument = (
            build_credit_note_document(invoice, clinic, self._seller)
            if credit
            else build_invoice_document(invoice, clinic, self._seller)
        )
        try:
            return self._renderer.render_invoice(document)
        except Exception:
            logger.exception("invoice.pdf_failed", stage="render", invoice_id=str(invoice.id))
            raise PdfFailed("render") from None


class DownloadClinicInvoicePdf:
    """An owner's download: issued and paid invoices of their clinic only."""

    def __init__(self, *, uow: UnitOfWork, files: InvoiceFiles) -> None:
        self._uow = uow
        self._files = files

    def execute(self, ctx: RequestContext, invoice_id: UUID, *, credit: bool = False) -> InvoicePdf:
        with self._uow as uow:
            invoice = uow.tenant(ctx.clinic_id).invoices.get(invoice_id)
            if invoice is None or invoice.status not in OWNER_STATUSES:
                raise NotFound("invoice")
            pdf = self._files.file_for(uow, invoice, credit=credit)
            uow.commit()
        return pdf


class DownloadOpsInvoicePdf:
    """Ops: any clinic's invoice; a draft gives the preview."""

    def __init__(self, *, uow: UnitOfWork, files: InvoiceFiles) -> None:
        self._uow = uow
        self._files = files

    def execute(self, invoice_id: UUID, *, credit: bool = False) -> InvoicePdf:
        with self._uow as uow:
            pdf = self._files.file_for(uow, load_invoice(uow, invoice_id), credit=credit)
            uow.commit()
        return pdf

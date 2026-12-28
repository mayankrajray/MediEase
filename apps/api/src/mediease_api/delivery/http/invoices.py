"""MediEase's invoices to clinics (M8-P5 rules 4 and 5; FR-BIL-WA-02; Q5, Q8).

| Endpoint | Access |
|---|---|
| ``GET /api/v1/ops/invoices?period=`` | ``@ops``: every clinic's invoices, newest month first |
| ``GET /api/v1/ops/invoices/{id}`` | ``@ops``: one invoice with its lines |
| ``POST /api/v1/ops/invoices/{id}/issue`` | ``@ops``: number it; the owners are told; audited |
| ``POST /api/v1/ops/invoices/{id}/mark-paid`` | ``@ops``: with the UPI reference; audited |
| ``POST /api/v1/ops/invoices/{id}/void`` | ``@ops``: discard a draft; audited |
| ``POST /api/v1/ops/invoices/{id}/cancel`` | ``@ops``: a credit note cancels it in full; audited |
| ``POST /api/v1/ops/clinics/{clinic_id}/invoices`` | ``@ops``: draft a month again; audited |
| ``GET /api/v1/clinic/invoices`` | ``CLINIC_MANAGE`` (owners): issued, paid and cancelled |
| ``GET /api/v1/clinic/invoices/{id}`` | ``CLINIC_MANAGE``: one, with its lines; a draft is 404 |
| ``GET /api/v1/clinic/invoices/{id}/invoice.pdf`` | ``CLINIC_MANAGE``: its PDF (M8-P6) |
| ``GET /api/v1/clinic/invoices/{id}/credit-note.pdf`` | ``CLINIC_MANAGE``: a cancelled one's |
| ``GET /api/v1/ops/invoices/{id}/invoice.pdf`` | ``@ops``: its PDF; a draft's is a preview |
| ``GET /api/v1/ops/invoices/{id}/credit-note.pdf`` | ``@ops``: a cancelled one's credit note |

Prices include GST and no tax line is shown: MediEase has no GSTIN yet (Q5). The owner sees the
UPI reference of a paid invoice too (Q-P6-4); it never enters the audit log. The owner's list
carries ``payment``: whom to pay and the UPI ID (Q-P6-1). A cancelled invoice carries
``credit_note``: its number, date and reason, which the owner reads too (Q-CN-3).
"""

from __future__ import annotations

from typing import Any, Protocol
from uuid import UUID

from flask import Blueprint, Response, jsonify, request
from pydantic import BaseModel, ConfigDict, Field

from mediease_api.application.context import Actor
from mediease_api.application.invoicing.manage import (
    CancelInvoice,
    DraftInvoiceAgain,
    GetClinicInvoice,
    GetOpsInvoice,
    IssueInvoice,
    ListClinicInvoices,
    ListOpsInvoices,
    MarkInvoicePaid,
    VoidInvoice,
)
from mediease_api.application.invoicing.pdf import (
    PDF_CONTENT_TYPE,
    DownloadClinicInvoicePdf,
    DownloadOpsInvoicePdf,
    InvoicePdf,
)
from mediease_api.delivery.http.access import clinic, current_context, current_principal, ops
from mediease_api.delivery.http.request_info import request_info
from mediease_api.delivery.http.validation import parse_json
from mediease_api.domain.identity.permissions import Permission
from mediease_api.domain.invoicing.document import Seller
from mediease_api.domain.invoicing.draft import month_name
from mediease_api.domain.invoicing.invoice import Invoice
from mediease_api.domain.subscriptions.subscription import PLAN_NAMES
from mediease_api.ports.invoicing import InvoiceSummary


class InvoiceUseCases(Protocol):
    def download_clinic_invoice_pdf(self) -> DownloadClinicInvoicePdf: ...
    def download_ops_invoice_pdf(self) -> DownloadOpsInvoicePdf: ...
    def list_ops_invoices(self) -> ListOpsInvoices: ...
    def get_ops_invoice(self) -> GetOpsInvoice: ...
    def issue_invoice(self) -> IssueInvoice: ...
    def mark_invoice_paid(self) -> MarkInvoicePaid: ...
    def void_invoice(self) -> VoidInvoice: ...
    def cancel_invoice(self) -> CancelInvoice: ...
    def draft_invoice_again(self) -> DraftInvoiceAgain: ...
    def list_clinic_invoices(self) -> ListClinicInvoices: ...
    def get_clinic_invoice(self) -> GetClinicInvoice: ...


class MarkPaidIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reference: str = Field(min_length=1, max_length=100)


class CancelIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=1, max_length=200)


class DraftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    period: str = Field(pattern=r"^[0-9]{4}-(0[1-9]|1[0-2])$")


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def invoice_body(invoice: Invoice, *, for_ops: bool) -> dict[str, Any]:
    body: dict[str, Any] = {
        "id": str(invoice.id),
        "clinic_id": str(invoice.clinic_id),
        "period": invoice.period,
        "month": month_name(invoice.period),
        "status": invoice.status.value,
        "plan": invoice.plan.value,
        "plan_name": PLAN_NAMES[invoice.plan],
        "number": invoice.number,
        "total_paise": invoice.total_paise,
        "prices_include_gst": True,
        "lines": [
            {
                "position": line.position,
                "kind": line.kind.value,
                "description": line.description,
                "quantity": line.quantity,
                "amount_paise": line.amount_paise,
            }
            for line in invoice.lines
        ],
        "issued_at": _iso(invoice.issued_at),
        "paid_at": _iso(invoice.paid_at),
        "paid_reference": invoice.paid_reference,
        "credit_note": (
            {
                "number": invoice.credit_number,
                "issued_at": _iso(invoice.credited_at),
                "reason": invoice.credit_reason,
            }
            if invoice.credit_number is not None
            else None
        ),
        "created_at": invoice.created_at.isoformat(),
    }
    if for_ops:
        body |= {
            "unpriced_messages": invoice.unpriced_messages,
            "unrecorded_messages": invoice.unrecorded_messages,
            "voided_at": _iso(invoice.voided_at),
        }
    return body


def summary_body(summary: InvoiceSummary) -> dict[str, Any]:
    return {
        "id": str(summary.invoice_id),
        "clinic_id": str(summary.clinic_id),
        "clinic_name": summary.clinic_name,
        "period": summary.period,
        "month": month_name(summary.period),
        "status": summary.status.value,
        "plan": summary.plan.value,
        "number": summary.number,
        "total_paise": summary.total_paise,
        "unpriced_messages": summary.unpriced_messages,
        "unrecorded_messages": summary.unrecorded_messages,
        "issued_at": _iso(summary.issued_at),
        "paid_at": _iso(summary.paid_at),
        "credit_number": summary.credit_number,
        "credited_at": _iso(summary.credited_at),
    }


def _pdf(pdf: InvoicePdf) -> Response:
    response = Response(pdf.data, mimetype=PDF_CONTENT_TYPE)
    response.headers["Content-Disposition"] = f'inline; filename="{pdf.filename}"'
    return response


def create_invoices_blueprint(use_cases: InvoiceUseCases, seller: Seller) -> Blueprint:
    bp = Blueprint("invoices", __name__, url_prefix="/api/v1")

    @bp.after_request
    def _no_store(response: Response) -> Response:
        response.headers["Cache-Control"] = "no-store"
        return response

    def _actor() -> Actor:
        return Actor.for_user(current_principal().user, request_info())

    @bp.get("/ops/invoices")
    @ops
    def list_ops_invoices() -> Response:
        period = request.args.get("period") or None
        items = use_cases.list_ops_invoices().execute(period=period)
        return jsonify({"items": [summary_body(s) for s in items]})

    @bp.get("/ops/invoices/<uuid:invoice_id>")
    @ops
    def get_ops_invoice(invoice_id: UUID) -> Response:
        invoice = use_cases.get_ops_invoice().execute(invoice_id)
        return jsonify(invoice_body(invoice, for_ops=True))

    @bp.post("/ops/invoices/<uuid:invoice_id>/issue")
    @ops
    def issue_invoice(invoice_id: UUID) -> Response:
        invoice = use_cases.issue_invoice().execute(_actor(), invoice_id)
        return jsonify(invoice_body(invoice, for_ops=True))

    @bp.post("/ops/invoices/<uuid:invoice_id>/mark-paid")
    @ops
    def mark_invoice_paid(invoice_id: UUID) -> Response:
        body = parse_json(MarkPaidIn)
        invoice = use_cases.mark_invoice_paid().execute(_actor(), invoice_id, body.reference)
        return jsonify(invoice_body(invoice, for_ops=True))

    @bp.post("/ops/invoices/<uuid:invoice_id>/void")
    @ops
    def void_invoice(invoice_id: UUID) -> Response:
        invoice = use_cases.void_invoice().execute(_actor(), invoice_id)
        return jsonify(invoice_body(invoice, for_ops=True))

    @bp.post("/ops/invoices/<uuid:invoice_id>/cancel")
    @ops
    def cancel_invoice(invoice_id: UUID) -> Response:
        body = parse_json(CancelIn)
        invoice = use_cases.cancel_invoice().execute(_actor(), invoice_id, body.reason)
        return jsonify(invoice_body(invoice, for_ops=True))

    @bp.post("/ops/clinics/<uuid:clinic_id>/invoices")
    @ops
    def draft_invoice_again(clinic_id: UUID) -> tuple[Response, int]:
        body = parse_json(DraftIn)
        invoice = use_cases.draft_invoice_again().execute(_actor(), clinic_id, body.period)
        return jsonify(invoice_body(invoice, for_ops=True)), 201

    @bp.get("/clinic/invoices")
    @clinic(Permission.CLINIC_MANAGE)
    def list_clinic_invoices() -> Response:
        items = use_cases.list_clinic_invoices().execute(current_context())
        return jsonify(
            {
                "items": [invoice_body(i, for_ops=False) for i in items],
                # Q-P6-1: whom to pay; an unset UPI ID is null.
                "payment": {"seller_name": seller.name, "upi_id": seller.upi_id or None},
            }
        )

    @bp.get("/clinic/invoices/<uuid:invoice_id>")
    @clinic(Permission.CLINIC_MANAGE)
    def get_clinic_invoice(invoice_id: UUID) -> Response:
        invoice = use_cases.get_clinic_invoice().execute(current_context(), invoice_id)
        return jsonify(invoice_body(invoice, for_ops=False))

    @bp.get("/clinic/invoices/<uuid:invoice_id>/invoice.pdf")
    @clinic(Permission.CLINIC_MANAGE)
    def download_clinic_invoice_pdf(invoice_id: UUID) -> Response:
        return _pdf(use_cases.download_clinic_invoice_pdf().execute(current_context(), invoice_id))

    @bp.get("/clinic/invoices/<uuid:invoice_id>/credit-note.pdf")
    @clinic(Permission.CLINIC_MANAGE)
    def download_clinic_credit_note_pdf(invoice_id: UUID) -> Response:
        use_case = use_cases.download_clinic_invoice_pdf()
        return _pdf(use_case.execute(current_context(), invoice_id, credit=True))

    @bp.get("/ops/invoices/<uuid:invoice_id>/invoice.pdf")
    @ops
    def download_ops_invoice_pdf(invoice_id: UUID) -> Response:
        return _pdf(use_cases.download_ops_invoice_pdf().execute(invoice_id))

    @bp.get("/ops/invoices/<uuid:invoice_id>/credit-note.pdf")
    @ops
    def download_ops_credit_note_pdf(invoice_id: UUID) -> Response:
        return _pdf(use_cases.download_ops_invoice_pdf().execute(invoice_id, credit=True))

    return bp

"""MediEase's invoices over HTTP (M8-P5 rules 4 and 5; FR-BIL-WA-02; Q5, Q7, Q8).

Ops list every clinic's invoices, issue a draft (numbered; the owners told in the app and by
email), mark it paid with the UPI reference, discard a draft and draft a month again. Owners see
their own issued and paid invoices only; another clinic's are 404.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import text

from mediease_api.adapters.email.console import ConsoleEmailAdapter
from mediease_api.adapters.ids.uuid7 import Uuid7Generator
from mediease_api.application.invoicing.drafts import draft_month
from mediease_api.application.invoicing.emails import SendInvoiceEmail
from mediease_api.domain.invoicing.invoice import INVOICE_ZONE, financial_year
from mediease_api.domain.invoicing.usage import billing_period, period_bounds
from mediease_api.domain.jobs.job import INVOICE_EMAIL_KIND, ClaimedJob
from mediease_api.domain.shared.time import local_date
from tests.conftest import UowFactory, World
from tests.integration.test_visits_http import _code, _send

IDS = Uuid7Generator()
OPS = "/api/v1/ops/invoices"
OWN = "/api/v1/clinic/invoices"


def _draft(uow_factory: UowFactory, clinic_id: UUID, period: str = "2026-11") -> str:
    with uow_factory() as uow:
        invoice = draft_month(uow, clinic_id, period, ids=IDS, now=datetime.now(UTC))
        assert invoice is not None
        uow.commit()
    return str(invoice.id)


def _rows(uow_factory: UowFactory, sql: str, **params: Any) -> list[Any]:
    with uow_factory() as uow:
        return list(uow._require_open().session.execute(text(sql), params))


def test_rule_4_ops_see_drafts_owners_see_only_issued_invoices(
    world: World, uow_factory: UowFactory
) -> None:
    invoice_id = _draft(uow_factory, world.a.clinic.id)
    ops = world.client_for(world.ops)
    listed = ops.get(OPS).get_json()["items"]
    [row] = [i for i in listed if i["id"] == invoice_id]
    assert (row["clinic_name"], row["status"], row["period"], row["month"]) == (
        world.a.clinic.name,
        "DRAFT",
        "2026-11",
        "November 2026",
    )
    assert [i["id"] for i in ops.get(f"{OPS}?period=2026-10").get_json()["items"]] == []
    assert ops.get(f"{OPS}?period=2026-13").status_code == 422
    detail = ops.get(f"{OPS}/{invoice_id}").get_json()
    assert detail["prices_include_gst"] is True and detail["lines"][0]["kind"] == "SUBSCRIPTION"

    owner = world.client_for(world.a.owner)
    assert owner.get(OWN).get_json()["items"] == []
    assert owner.get(f"{OWN}/{invoice_id}").status_code == 404
    assert world.client_for(world.a.desk).get(OWN).status_code == 403
    # Clinic staff never reach the ops routes.
    assert owner.get(OPS).status_code == 403
    assert _send(owner, "POST", f"{OPS}/{invoice_id}/issue").status_code == 403


def test_rule_4_q7_q8_issuing_numbers_the_invoice_and_tells_the_owners(
    world: World, uow_factory: UowFactory
) -> None:
    invoice_id = _draft(uow_factory, world.a.clinic.id)
    ops = world.client_for(world.ops)
    issued = _send(ops, "POST", f"{OPS}/{invoice_id}/issue")
    assert issued.status_code == 200, issued.get_json()
    year = financial_year(local_date(datetime.now(UTC), INVOICE_ZONE))
    body = issued.get_json()
    assert (body["status"], body["number"]) == ("ISSUED", f"ME/{year}/0001")
    again = _send(ops, "POST", f"{OPS}/{invoice_id}/issue")
    assert (again.status_code, _code(again)) == (409, "SUB_INVOICE_NOT_DRAFT")

    owner = world.client_for(world.a.owner)
    [mine] = owner.get(OWN).get_json()["items"]
    assert (mine["id"], mine["number"]) == (invoice_id, f"ME/{year}/0001")
    assert mine["paid_reference"] is None and "unrecorded_messages" not in mine
    assert owner.get(f"{OWN}/{invoice_id}").status_code == 200
    # Another clinic's owner cannot reach it (ADR-0003).
    assert world.client_for(world.b.owner).get(f"{OWN}/{invoice_id}").status_code == 404

    notices = owner.get("/api/v1/notifications").get_json()["items"]
    [notice] = [n for n in notices if n["kind"] == "invoice.issued"]
    assert notice["title"] == f"MediEase invoice ME/{year}/0001 for November 2026"
    assert notice["link"] == "/settings/invoices"
    desk_kinds = {
        n["kind"]
        for n in world.client_for(world.a.desk).get("/api/v1/notifications").get_json()["items"]
    }
    assert "invoice.issued" not in desk_kinds

    [audit] = _rows(
        uow_factory,
        "SELECT actor_type, metadata FROM audit_events WHERE action = 'invoice.issued'",
    )
    assert audit.actor_type == "OPS"
    assert audit.metadata == {"period": "2026-11", "number": f"ME/{year}/0001"}

    # One email job per active owner; the handler sends it with the number and the total.
    jobs = _rows(
        uow_factory,
        "SELECT clinic_id, payload FROM jobs WHERE kind = :k",
        k=INVOICE_EMAIL_KIND,
    )
    assert [(j.clinic_id, j.payload["user_id"]) for j in jobs] == [
        (world.a.clinic.id, str(world.a.owner.id))
    ]
    port = ConsoleEmailAdapter()
    SendInvoiceEmail(uow=uow_factory(), email=port, public_base_url="https://app.example")(
        ClaimedJob(
            id=IDS.new_id(),
            kind=INVOICE_EMAIL_KIND,
            clinic_id=world.a.clinic.id,
            payload=jobs[0].payload,
            attempts=1,
            max_attempts=5,
            request_id=None,
            locked_by="test",
        )
    )
    [sent] = port.sent
    assert sent.subject == f"MediEase invoice ME/{year}/0001 for November 2026"
    assert "Prices include GST" in sent.text
    assert "https://app.example/settings/invoices" in sent.text
    assert "₹5,000.00" in sent.text  # a clinic from before plans is Plus: ₹5,000 a month


def test_rule_5_paid_with_the_upi_reference_and_never_twice(
    world: World, uow_factory: UowFactory
) -> None:
    invoice_id = _draft(uow_factory, world.a.clinic.id)
    ops = world.client_for(world.ops)
    early = _send(ops, "POST", f"{OPS}/{invoice_id}/mark-paid", {"reference": "UPI-1"})
    assert (early.status_code, _code(early)) == (409, "SUB_INVOICE_NOT_ISSUED")
    _send(ops, "POST", f"{OPS}/{invoice_id}/issue")
    assert _send(ops, "POST", f"{OPS}/{invoice_id}/mark-paid", {"reference": ""}).status_code == 422
    paid = _send(ops, "POST", f"{OPS}/{invoice_id}/mark-paid", {"reference": "UPI-4021-7788"})
    assert paid.status_code == 200, paid.get_json()
    assert (paid.get_json()["status"], paid.get_json()["paid_reference"]) == (
        "PAID",
        "UPI-4021-7788",
    )
    twice = _send(ops, "POST", f"{OPS}/{invoice_id}/mark-paid", {"reference": "UPI-2"})
    assert (twice.status_code, _code(twice)) == (409, "SUB_INVOICE_NOT_ISSUED")
    [audit] = _rows(uow_factory, "SELECT metadata FROM audit_events WHERE action = 'invoice.paid'")
    assert "UPI" not in str(audit.metadata)
    [mine] = world.client_for(world.a.owner).get(OWN).get_json()["items"]
    assert mine["status"] == "PAID" and mine["paid_at"] is not None
    # Q-P6-4: the owner sees the reference they paid with, to match their bank statement.
    assert mine["paid_reference"] == "UPI-4021-7788"


def test_rule_5_a_draft_is_voided_and_its_month_drafted_again_on_purpose(
    world: World, uow_factory: UowFactory
) -> None:
    invoice_id = _draft(uow_factory, world.a.clinic.id, "2026-10")
    ops = world.client_for(world.ops)
    drafts = f"/api/v1/ops/clinics/{world.a.clinic.id}/invoices"
    busy = _send(ops, "POST", drafts, {"period": "2026-10"})
    assert (busy.status_code, _code(busy)) == (409, "SUB_NOTHING_TO_INVOICE")
    voided = _send(ops, "POST", f"{OPS}/{invoice_id}/void")
    assert voided.status_code == 200 and voided.get_json()["status"] == "VOID"
    again = _send(ops, "POST", f"{OPS}/{invoice_id}/void")
    assert (again.status_code, _code(again)) == (409, "SUB_INVOICE_NOT_DRAFT")
    redrafted = _send(ops, "POST", drafts, {"period": "2026-10"})
    assert redrafted.status_code == 201, redrafted.get_json()
    assert redrafted.get_json()["id"] != invoice_id
    assert _send(ops, "POST", drafts, {"period": "October"}).status_code == 422
    actions = [
        r.action
        for r in _rows(
            uow_factory,
            "SELECT action FROM audit_events WHERE entity_type = 'invoice'"
            " ORDER BY occurred_at, id",
        )
    ]
    assert actions == ["invoice.voided", "invoice.drafted"]
    assert ops.get(f"{OPS}/{UUID(int=1)}").status_code == 404


def _next(period: str) -> str:
    _, after = period_bounds(period)
    return f"{after.year:04d}-{after.month:02d}"


def test_rule_5_only_a_month_that_has_ended_is_drafted(world: World) -> None:
    ops = world.client_for(world.ops)
    drafts = f"/api/v1/ops/clinics/{world.a.clinic.id}/invoices"
    current = billing_period(datetime.now(UTC), world.a.clinic.timezone)
    for period in (current, _next(_next(current))):
        refused = _send(ops, "POST", drafts, {"period": period})
        assert (refused.status_code, _code(refused)) == (422, "SUB_MONTH_NOT_ENDED"), period
    missing = _send(ops, "POST", f"/api/v1/ops/clinics/{UUID(int=1)}/invoices", {"period": current})
    assert missing.status_code == 404


# --- M8-P6: the PDF and whom to pay ---------------------------------------------------------------


def _text(pdf: bytes) -> str:
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(pdf)
    try:
        return "\n".join(doc[i].get_textpage().get_text_range() for i in range(len(doc)))
    finally:
        doc.close()


def test_q_p6_1_the_owners_list_says_whom_to_pay(world: World) -> None:
    body = world.client_for(world.a.owner).get(OWN).get_json()
    assert body["payment"]["seller_name"] == "MediEase"
    assert set(body["payment"]) == {"seller_name", "upi_id"}


def test_q_p6_3_the_pdf_is_kept_per_state_and_a_draft_is_only_previewed(
    world: World, uow_factory: UowFactory
) -> None:
    invoice_id = _draft(uow_factory, world.a.clinic.id)
    ops, owner = world.client_for(world.ops), world.client_for(world.a.owner)
    # A draft: ops preview it, marked; the owner cannot reach it.
    preview = ops.get(f"{OPS}/{invoice_id}/invoice.pdf")
    assert preview.status_code == 200 and preview.mimetype == "application/pdf"
    assert "Draft" in _text(preview.data) and "not issued" in _text(preview.data)
    assert owner.get(f"{OWN}/{invoice_id}/invoice.pdf").status_code == 404

    _send(ops, "POST", f"{OPS}/{invoice_id}/issue")
    first = owner.get(f"{OWN}/{invoice_id}/invoice.pdf")
    assert first.status_code == 200, first.get_json()
    text = _text(first.data)
    year = financial_year(local_date(datetime.now(UTC), INVOICE_ZONE))
    assert f"ME/{year}/0001" in text and "November 2026" in text
    assert "Prices include GST." in text and world.a.clinic.name in text
    assert "Draft" not in text
    assert f"invoice-ME-{year}-0001.pdf" in first.headers["Content-Disposition"]
    # Kept: the second download is the same file, for the owner and for ops.
    assert owner.get(f"{OWN}/{invoice_id}/invoice.pdf").data == first.data
    assert ops.get(f"{OPS}/{invoice_id}/invoice.pdf").data == first.data

    _send(ops, "POST", f"{OPS}/{invoice_id}/mark-paid", {"reference": "UPI-77"})
    paid = owner.get(f"{OWN}/{invoice_id}/invoice.pdf")
    assert paid.data != first.data and "UPI ref UPI-77" in _text(paid.data)
    # Another clinic's owner cannot reach it.
    other = world.client_for(world.b.owner).get(f"{OWN}/{invoice_id}/invoice.pdf")
    assert other.status_code == 404


def test_q_p6_3_a_void_invoice_has_no_pdf(world: World, uow_factory: UowFactory) -> None:
    invoice_id = _draft(uow_factory, world.a.clinic.id)
    ops = world.client_for(world.ops)
    _send(ops, "POST", f"{OPS}/{invoice_id}/void")
    void = ops.get(f"{OPS}/{invoice_id}/invoice.pdf")
    assert (void.status_code, _code(void)) == (409, "SUB_INVOICE_NOT_ISSUED")


# --- M8 credit notes ------------------------------------------------------------------------------


def test_q_cn_1_6_a_credit_note_cancels_a_paid_invoice_and_tells_the_owners(
    world: World, uow_factory: UowFactory
) -> None:
    invoice_id = _draft(uow_factory, world.a.clinic.id)
    ops = world.client_for(world.ops)
    cancel = f"{OPS}/{invoice_id}/cancel"
    early = _send(ops, "POST", cancel, {"reason": "Wrong plan"})
    assert (early.status_code, _code(early)) == (409, "SUB_INVOICE_NOT_CANCELLABLE")
    _send(ops, "POST", f"{OPS}/{invoice_id}/issue")
    _send(ops, "POST", f"{OPS}/{invoice_id}/mark-paid", {"reference": "UPI-55"})
    assert _send(ops, "POST", cancel, {"reason": ""}).status_code == 422
    assert _send(ops, "POST", cancel, {"reason": "x" * 201}).status_code == 422
    owner = world.client_for(world.a.owner)
    assert _send(owner, "POST", cancel, {"reason": "Wrong plan"}).status_code == 403

    done = _send(ops, "POST", cancel, {"reason": "Charged on the wrong plan"})
    assert done.status_code == 200, done.get_json()
    year = financial_year(local_date(datetime.now(UTC), INVOICE_ZONE))
    body = done.get_json()
    assert body["status"] == "CANCELLED"
    assert body["credit_note"]["number"] == f"ME/CN/{year}/0001"
    assert body["credit_note"]["reason"] == "Charged on the wrong plan"
    assert body["paid_reference"] == "UPI-55"  # Q-CN-2: the payment stays on record
    twice = _send(ops, "POST", cancel, {"reason": "Again"})
    assert (twice.status_code, _code(twice)) == (409, "SUB_INVOICE_NOT_CANCELLABLE")
    [row] = [i for i in ops.get(OPS).get_json()["items"] if i["id"] == invoice_id]
    assert (row["status"], row["credit_number"]) == ("CANCELLED", f"ME/CN/{year}/0001")

    # Q-CN-3, Q-CN-4: the owner sees it with the reason, in the app and by email.
    [mine] = owner.get(OWN).get_json()["items"]
    assert (mine["status"], mine["credit_note"]["reason"]) == (
        "CANCELLED",
        "Charged on the wrong plan",
    )
    notices = owner.get("/api/v1/notifications").get_json()["items"]
    [notice] = [n for n in notices if n["kind"] == "invoice.credited"]
    assert notice["title"] == (
        f"MediEase credit note ME/CN/{year}/0001 cancels invoice ME/{year}/0001"
    )
    jobs = _rows(
        uow_factory,
        "SELECT payload FROM jobs WHERE kind = :k AND payload ? 'document'",
        k=INVOICE_EMAIL_KIND,
    )
    assert [j.payload["document"] for j in jobs] == ["credit_note"]
    port = ConsoleEmailAdapter()
    SendInvoiceEmail(uow=uow_factory(), email=port, public_base_url="https://app.example")(
        ClaimedJob(
            id=IDS.new_id(),
            kind=INVOICE_EMAIL_KIND,
            clinic_id=world.a.clinic.id,
            payload=jobs[0].payload,
            attempts=1,
            max_attempts=5,
            request_id=None,
            locked_by="test",
        )
    )
    [sent] = port.sent
    assert sent.subject == f"MediEase credit note ME/CN/{year}/0001 for November 2026"
    assert "Reason: Charged on the wrong plan" in sent.text
    assert "contact you about the amount you paid" in sent.text

    [audit] = _rows(
        uow_factory, "SELECT metadata FROM audit_events WHERE action = 'invoice.credited'"
    )
    assert audit.metadata == {
        "period": "2026-11",
        "number": f"ME/{year}/0001",
        "credit_number": f"ME/CN/{year}/0001",
    }

    # Q-CN-6: both PDFs; the credit note's names the invoice it cancels.
    note = owner.get(f"{OWN}/{invoice_id}/credit-note.pdf")
    assert note.status_code == 200 and note.mimetype == "application/pdf"
    text_of_note = _text(note.data)
    assert "Credit note" in text_of_note and f"ME/{year}/0001" in text_of_note
    assert "Charged on the wrong plan" in text_of_note
    assert owner.get(f"{OWN}/{invoice_id}/credit-note.pdf").data == note.data
    assert "Cancelled in full by credit note" in _text(
        owner.get(f"{OWN}/{invoice_id}/invoice.pdf").data
    )
    assert ops.get(f"{OPS}/{invoice_id}/credit-note.pdf").status_code == 200

    # Q-CN-5: the month is free to be drafted again, and the new invoice gets the next number.
    redrafted = _send(
        ops, "POST", f"/api/v1/ops/clinics/{world.a.clinic.id}/invoices", {"period": "2026-11"}
    )
    assert redrafted.status_code == 201, redrafted.get_json()
    issued = _send(ops, "POST", f"{OPS}/{redrafted.get_json()['id']}/issue")
    assert issued.get_json()["number"] == f"ME/{year}/0002"


def test_q_cn_6_an_invoice_not_cancelled_has_no_credit_note(
    world: World, uow_factory: UowFactory
) -> None:
    invoice_id = _draft(uow_factory, world.a.clinic.id)
    ops = world.client_for(world.ops)
    assert ops.get(f"{OPS}/{invoice_id}/credit-note.pdf").status_code == 404
    _send(ops, "POST", f"{OPS}/{invoice_id}/issue")
    owner = world.client_for(world.a.owner)
    assert owner.get(f"{OWN}/{invoice_id}/credit-note.pdf").status_code == 404
    assert owner.get(OWN).get_json()["items"][0]["credit_note"] is None

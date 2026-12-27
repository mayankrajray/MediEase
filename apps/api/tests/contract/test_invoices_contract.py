"""MediEase's invoices against contracts/openapi.yaml (ADR-0008, M8-P5)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from openapi_core import OpenAPI

from mediease_api.adapters.ids.uuid7 import Uuid7Generator
from mediease_api.application.invoicing.drafts import draft_month
from tests.conftest import UowFactory, World
from tests.contract.test_scheduling_contract import _check, _send, openapi  # noqa: F401

OPS = "/api/v1/ops/invoices"
OWN = "/api/v1/clinic/invoices"


def _expect(openapi: OpenAPI, resp: Any, status: int) -> Any:  # noqa: F811
    assert resp.status_code == status, resp.get_json()
    _check(openapi, resp)
    return resp.get_json()


def test_adr_0008_the_invoice_routes_match_the_contract(
    openapi: OpenAPI,  # noqa: F811
    world: World,
    uow_factory: UowFactory,
) -> None:
    ids = Uuid7Generator()
    with uow_factory() as uow:
        for period in ("2026-10", "2026-11"):
            draft_month(uow, world.a.clinic.id, period, ids=ids, now=datetime.now(UTC))
        uow.commit()
    ops, owner = world.client_for(world.ops), world.client_for(world.a.owner)
    items = _expect(openapi, _send(ops, "GET", OPS), 200)["items"]
    november, october = (i["id"] for i in items)
    _expect(openapi, _send(ops, "GET", f"{OPS}?period=2026-11"), 200)
    _expect(openapi, _send(ops, "GET", f"{OPS}/{november}"), 200)
    _expect(openapi, _send(ops, "POST", f"{OPS}/{november}/issue"), 200)
    _expect(openapi, _send(ops, "POST", f"{OPS}/{november}/issue"), 409)
    _expect(openapi, _send(ops, "POST", f"{OPS}/{november}/mark-paid", {"reference": "UPI-9"}), 200)
    _expect(openapi, _send(ops, "POST", f"{OPS}/{october}/void"), 200)
    drafts = f"/api/v1/ops/clinics/{world.a.clinic.id}/invoices"
    _expect(openapi, _send(ops, "POST", drafts, {"period": "2026-10"}), 201)
    _expect(openapi, _send(ops, "POST", drafts, {"period": "2026-10"}), 409)

    _expect(openapi, _send(owner, "GET", OWN), 200)
    _expect(openapi, _send(owner, "GET", f"{OWN}/{november}"), 200)
    # M8-P6: the PDFs (binary bodies are checked for their status and media type).
    for url in (f"{OWN}/{november}/invoice.pdf", f"{OPS}/{november}/invoice.pdf"):
        pdf = _send(owner if url.startswith(OWN) else ops, "GET", url)
        assert (pdf.status_code, pdf.mimetype) == (200, "application/pdf")
    _expect(openapi, _send(owner, "GET", f"{OWN}/{october}/invoice.pdf"), 404)
    _expect(openapi, _send(owner, "GET", f"{OWN}/{october}"), 404)
    _expect(openapi, _send(world.client_for(world.a.desk), "GET", OWN), 403)

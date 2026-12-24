"""M10-P4 (billing R52): the portal's bills say how they were paid, by method name only."""

from __future__ import annotations

from typing import Any

from tests.conftest import World
from tests.integration.test_appointments_http import _patient
from tests.integration.test_bills_http import BILLS, _ok
from tests.integration.test_payments_http import _issued, _pay
from tests.integration.test_visits_http import _send
from tests.portal_helpers import link_by_invite, portal_client


def _modes(items: list[dict[str, Any]]) -> dict[str, list[str]]:
    return {b["number"]: b["payment_modes"] for b in items}


def test_m10_p4_portal_bills_list_their_payment_methods_once_each_in_order(world: World) -> None:
    desk = world.client_for(world.a.desk)
    patient = _patient(desk)

    split = _issued(desk, patient, 60000)
    _ok(_pay(desk, split, 20000), 201)
    _ok(_pay(desk, split, 30000, mode="UPI", reference="UPI-0001"), 201)
    _ok(_pay(desk, split, 10000), 201)  # Cash again: listed once

    voided = _issued(desk, patient, 40000)
    card = _ok(_pay(desk, voided, 40000, mode="CARD"), 201)["payments"][0]["id"]
    _ok(_send(desk, "POST", f"{BILLS}/{voided['id']}/payments/{card}/void", {"reason": "Wrong"}))
    _ok(_pay(desk, voided, 40000, mode="UPI"), 201)

    # A refund needs a credit first (R33): two lines paid in cash, one credited, refunded by UPI.
    refunded = _issued(desk, patient, 30000, 10000)
    _ok(_pay(desk, refunded, 40000), 201)
    credit = {"line_ids": [refunded["lines"][1]["id"]], "reason": "Not done"}
    _ok(_send(desk, "POST", f"{BILLS}/{refunded['id']}/credit-notes", credit), 201)
    refund = {"kind": "REFUND", "mode": "UPI", "amount_paise": 10000}
    _ok(_send(desk, "POST", f"{BILLS}/{refunded['id']}/payments", refund), 201)

    unpaid = _issued(desk, patient, 50000)

    account = portal_client(world, email="asha.modes@example.test")
    link_by_invite(desk, account, patient)
    listed = _ok(account.get("/api/v1/portal/bills"))["items"]

    assert _modes(listed) == {
        split["number"]: ["CASH", "UPI"],
        voided["number"]: ["UPI"],  # the voided card payment is not how it was paid
        refunded["number"]: ["CASH"],  # a refund is not a way of paying
        unpaid["number"]: [],
    }
    # Names only: no amounts, references or who took the payment.
    assert set(listed[0]) == {
        "id",
        "clinic_id",
        "clinic_name",
        "number",
        "bill_date",
        "total_paise",
        "balance_paise",
        "cancelled",
        "payment_modes",
    }

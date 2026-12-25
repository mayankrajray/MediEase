"""The clinic frame's reads: real responses checked against contracts/openapi.yaml (M10-P5a)."""

from __future__ import annotations

from openapi_core import OpenAPI

from tests.conftest import UowFactory, World
from tests.contract.test_scheduling_contract import _check, _send, openapi  # noqa: F401
from tests.integration.test_appointments_http import _patient
from tests.integration.test_payments_http import _issued
from tests.integration.test_recent_patients_http import _seen
from tests.sessions_now import running_session


def test_adr_0008_m10_p5a_counts_match_the_contract_for_every_role(
    openapi: OpenAPI,  # noqa: F811
    world: World,
) -> None:
    owner = world.client_for(world.a.owner)
    session = running_session(owner, world.a.doctor.id)
    patient = _patient(owner)
    booked = _send(
        owner, "POST", "/api/v1/appointments", {"session_id": session["id"], "patient_id": patient}
    )
    assert booked.status_code == 201
    _issued(owner, patient, 25000)
    for user in (world.a.owner, world.a.doctor_user, world.a.desk):
        resp = _send(world.client_for(user), "GET", "/api/v1/clinic/counts")
        assert resp.status_code == 200, resp.get_json()
        _check(openapi, resp)

    first = _send(owner, "GET", "/api/v1/clinic/counts")
    owner.environ_base["HTTP_IF_NONE_MATCH"] = first.headers["ETag"]
    try:
        unchanged = _send(owner, "GET", "/api/v1/clinic/counts")
    finally:
        del owner.environ_base["HTTP_IF_NONE_MATCH"]
    assert unchanged.status_code == 304
    _check(openapi, unchanged)


def test_adr_0008_m10_p5a_recent_patients_match_the_contract(
    openapi: OpenAPI,  # noqa: F811
    world: World,
    uow_factory: UowFactory,
) -> None:
    desk = world.client_for(world.a.desk)
    _seen(uow_factory, world.a, _patient(desk, "Asha Rao"), 2)
    resp = _send(desk, "GET", "/api/v1/patients/recent?days=7")
    assert resp.status_code == 200 and resp.get_json()["groups"], resp.get_json()
    _check(openapi, resp)

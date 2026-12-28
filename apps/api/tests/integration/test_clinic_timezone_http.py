"""MediEase changes a clinic's timezone (issue #133; Q-T1..4).

Ops change it over HTTP; the clinic's future sessions then follow the new zone's times. A clinic
with bookings today or later is refused, the same zone and an unknown one are 422, and clinic
staff never reach the route. The owner's audit log shows the change.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text

from tests.conftest import UowFactory, World
from tests.integration.test_messaging_db import _booked
from tests.integration.test_visits_http import _code, _send

KOLKATA = ZoneInfo("Asia/Kolkata")


def _url(world: World) -> str:
    return f"/api/v1/ops/clinics/{world.a.clinic.id}/timezone"


def _rows(uow_factory: UowFactory, sql: str, **params: Any) -> list[Any]:
    with uow_factory() as uow:
        return list(uow._require_open().session.execute(text(sql), params))


def test_issue_133_q_t1_future_sessions_follow_the_new_zone(
    world: World, uow_factory: UowFactory
) -> None:
    owner = world.client_for(world.a.owner)
    ops = world.client_for(world.ops)
    day = (datetime.now(KOLKATA) + timedelta(days=2)).date().isoformat()
    added = _send(
        owner,
        "POST",
        f"/api/v1/clinic/doctors/{world.a.doctor.id}/schedule-exceptions",
        {
            "kind": "EXTRA",
            "on_date": day,
            "start_time": "10:00",
            "end_time": "11:00",
            "capacity": 5,
        },
    )
    assert added.status_code == 201, added.get_json()
    sessions = f"/api/v1/sessions?date={day}&doctor_id={world.a.doctor.id}"
    [before] = owner.get(sessions).get_json()["items"]
    assert before["starts_at"].startswith(f"{day}T04:30:00")  # 10:00 in Kolkata

    changed = _send(ops, "PUT", _url(world), {"timezone": "Asia/Dubai"})
    assert changed.status_code == 200, changed.get_json()
    assert changed.get_json()["timezone"] == "Asia/Dubai"
    assert owner.get("/api/v1/clinic").get_json()["timezone"] == "Asia/Dubai"
    [after] = owner.get(sessions).get_json()["items"]
    assert after["starts_at"].startswith(f"{day}T06:00:00")  # 10:00 in Dubai

    # Q-T2: the owner's audit log says what changed, from and to.
    [audit] = _rows(
        uow_factory,
        "SELECT actor_type, metadata FROM audit_events WHERE action = 'clinic.timezone_changed'",
    )
    assert audit.actor_type == "OPS"
    assert audit.metadata == {"from": "Asia/Kolkata", "to": "Asia/Dubai"}


def test_issue_133_q_t1_a_clinic_with_upcoming_bookings_keeps_its_zone(world: World) -> None:
    _booked(world)
    ops = world.client_for(world.ops)
    refused = _send(ops, "PUT", _url(world), {"timezone": "Asia/Dubai"})
    assert (refused.status_code, _code(refused)) == (409, "CLN_CLINIC_HAS_BOOKINGS")
    assert refused.get_json()["error"]["details"]["count"] == "1"
    owner = world.client_for(world.a.owner)
    assert owner.get("/api/v1/clinic").get_json()["timezone"] == "Asia/Kolkata"


def test_issue_133_the_same_or_an_unknown_zone_is_refused_and_staff_never_reach_it(
    world: World,
) -> None:
    ops = world.client_for(world.ops)
    assert _send(ops, "PUT", _url(world), {"timezone": "Asia/Kolkata"}).status_code == 422
    assert _send(ops, "PUT", _url(world), {"timezone": "Mars/Olympus"}).status_code == 422
    assert _send(ops, "PUT", _url(world), {"timezone": ""}).status_code == 422
    owner = world.client_for(world.a.owner)
    assert _send(owner, "PUT", _url(world), {"timezone": "Asia/Dubai"}).status_code == 403
    missing = f"/api/v1/ops/clinics/{world.b.clinic.id.__class__(int=1)}/timezone"
    assert _send(ops, "PUT", missing, {"timezone": "Asia/Dubai"}).status_code == 404

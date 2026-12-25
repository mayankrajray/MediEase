"""The clinic frame's badges over HTTP on PostgreSQL (M10-P5a, issue #108).

``GET /api/v1/clinic/counts``: today's queue still to see, open booking requests, follow-ups due
and what patients owe, scoped as *Today* is (a doctor gets their own queue and follow-ups, and no
requests or dues), with an ETag, and clinic B's numbers never in clinic A's.
"""

from __future__ import annotations

from typing import Any

from flask.testing import FlaskClient

from tests.builders import a_doctor
from tests.conftest import UowFactory, World
from tests.integration.test_appointments_http import _patient
from tests.integration.test_payments_http import _issued, _pay
from tests.integration.test_queue_http import _book, _move
from tests.integration.test_reminders_http import _past_prescription
from tests.sessions_now import running_session

URL = "/api/v1/clinic/counts"


def _counts(client: FlaskClient, query: str = "") -> dict[str, Any]:
    resp = client.get(URL + query)
    assert resp.status_code == 200, resp.get_json()
    body: dict[str, Any] = resp.get_json()
    return body


def test_m10_p5a_the_front_desk_counts_the_clinic(world: World, uow_factory: UowFactory) -> None:
    other = a_doctor(world.a.clinic.id, display_name="Dr. Other Sample")
    with uow_factory() as uow:
        uow.tenant(world.a.clinic.id).doctors.add(other)
        uow.commit()
    owner, desk = world.client_for(world.a.owner), world.client_for(world.a.desk)
    doctor = world.client_for(world.a.doctor_user)
    mine = running_session(owner, world.a.doctor.id)
    theirs = running_session(owner, other.id)
    asha, bina, _chetan = (
        _book(desk, mine["id"], _patient(desk, n)) for n in ("Asha Rao", "Bina Shah", "Chetan Iyer")
    )
    _book(desk, theirs["id"], _patient(desk, "Deepa Nair"))
    assert _move(desk, asha, "BOOKED", "ARRIVED").status_code == 200
    assert _move(desk, bina, "BOOKED", "ARRIVED").status_code == 200
    assert _move(doctor, bina, "ARRIVED", "IN_CONSULTATION").status_code == 200
    assert _move(doctor, bina, "IN_CONSULTATION", "COMPLETED").status_code == 200
    _past_prescription(
        uow_factory, world, _patient(desk, "Esha Pai"), days_ago=20, follow_up_after=7
    )
    part_paid = _issued(desk, _patient(desk, "Farah Khan"), 50000)
    assert _pay(desk, part_paid, 20000).status_code == 201
    _issued(desk, _patient(desk, "Gita Rao"), 10000)

    resp = desk.get(URL)
    assert resp.status_code == 200 and resp.headers["Cache-Control"] == "no-store"
    assert resp.get_json() == {
        "queue_remaining": 3,  # Asha waiting, Chetan and Deepa booked; Bina is done
        "booking_requests_open": 0,
        "follow_ups_due": 1,
        "dues_paise": 40000,
    }
    assert _counts(owner)["dues_paise"] == 40000
    # Today says the same, with how many patients and bills.
    today = desk.get("/api/v1/dashboard/today").get_json()
    assert today["dues"] == {"total_paise": 40000, "patients": 2, "bills": 2}
    assert doctor.get("/api/v1/dashboard/today").get_json()["dues"] is None

    # A doctor: their own queue and follow-ups; requests and dues are not theirs to badge.
    assert _counts(doctor) == {
        "queue_remaining": 2,
        "booking_requests_open": None,
        "follow_ups_due": 1,
        "dues_paise": None,
    }


def test_m10_p5a_a_quiet_clinic_is_all_zeros(world: World) -> None:
    assert _counts(world.client_for(world.a.desk)) == {
        "queue_remaining": 0,
        "booking_requests_open": 0,
        "follow_ups_due": 0,
        "dues_paise": 0,
    }


def test_m10_p5a_an_unchanged_answer_is_a_304(world: World) -> None:
    owner, desk = world.client_for(world.a.owner), world.client_for(world.a.desk)
    session = running_session(owner, world.a.doctor.id)
    first = desk.get(URL)
    tag = first.headers["ETag"]
    again = desk.get(URL, headers={"If-None-Match": tag})
    assert (again.status_code, again.data) == (304, b"")
    _book(desk, session["id"], _patient(desk))
    changed = desk.get(URL, headers={"If-None-Match": tag})
    assert changed.status_code == 200 and changed.get_json()["queue_remaining"] == 1


def test_m10_p5a_counts_need_a_clinic_member_and_a_known_view(world: World) -> None:
    assert world.anonymous().get(URL).status_code == 401
    assert world.client_for(world.ops).get(URL).status_code == 403
    desk = world.client_for(world.a.desk)
    assert desk.get(URL + "?view=everyone").status_code == 422
    # The front desk has no doctor profile to ask for.
    assert desk.get(URL + "?view=doctor").get_json()["error"]["code"] == "CLN_NO_DOCTOR_PROFILE"


def test_nfr_08_m10_p5a_another_clinics_numbers_never_count(
    world: World, uow_factory: UowFactory
) -> None:
    owner_b = world.client_for(world.b.owner)
    session_b = running_session(owner_b, world.b.doctor.id)
    _book(owner_b, session_b["id"], _patient(owner_b, "Bina Shah"))
    _issued(owner_b, _patient(owner_b, "Chetan Iyer"), 30000)

    assert _counts(world.client_for(world.a.owner)) == {
        "queue_remaining": 0,
        "booking_requests_open": 0,
        "follow_ups_due": 0,
        "dues_paise": 0,
    }
    b = _counts(owner_b)
    assert (b["queue_remaining"], b["dues_paise"]) == (1, 30000)

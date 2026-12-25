"""Who each doctor saw recently, over HTTP on PostgreSQL (M10-P5a, issue #108).

``GET /api/v1/patients/recent?days=``: patients with a visit in the window, grouped by doctor,
latest visit first, with the visits counted in the window; anyone older is left to the lookup.
Who and when, never what; clinic B's visits never appear in clinic A's list.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

from flask.testing import FlaskClient

from mediease_api.domain.appointments.appointment import Appointment
from mediease_api.domain.prescriptions.prescription import (
    Advice,
    Prescription,
    PrescriptionItem,
)
from mediease_api.domain.scheduling.mode import BookingMode
from mediease_api.domain.scheduling.sessions import PlannedSession, Session
from mediease_api.domain.visits.visit import Visit, VisitStatus
from mediease_api.domain.visits.vitals import Vitals
from tests.builders import a_doctor, new_id
from tests.conftest import Tenant, UowFactory, World
from tests.integration.test_appointments_http import _patient
from tests.integration.test_payments_http import _issued

URL = "/api/v1/patients/recent"
KOLKATA = ZoneInfo("Asia/Kolkata")


def _seen(
    uow_factory: UowFactory,
    side: Tenant,
    patient_id: str,
    days_ago: int,
    *,
    doctor_id: UUID | None = None,
) -> UUID:
    """A completed visit ``days_ago`` with this clinic's doctor (or another of its doctors), an
    hour before now on that day (the window is counted from the real clock)."""
    starts = datetime.now(UTC) - timedelta(days=days_ago, hours=1)
    clinic_id = side.clinic.id
    doctor = doctor_id or side.doctor.id
    plan = PlannedSession(
        doctor, starts.date(), starts, starts + timedelta(hours=3), BookingMode.TOKENS, None, 5
    )
    with uow_factory() as uow:
        staff = uow.tenant(clinic_id)
        session = next(
            (s for s in staff.sessions.list_for_date(starts.date(), doctor_id=doctor)),
            None,
        )
        if session is None:
            session = Session.from_plan(plan, id=new_id(), clinic_id=clinic_id, now=starts)
            staff.sessions.add_missing([session])
        active = list(staff.appointments.list_active_for_sessions([session.id]))
        appointment = Appointment.book(
            session, id=new_id(), patient_id=UUID(patient_id), active=active, now=starts
        )
        staff.sessions.update(session)
        staff.appointments.add(appointment)
        visit = Visit(
            id=new_id(),
            clinic_id=clinic_id,
            patient_id=UUID(patient_id),
            doctor_id=doctor,
            appointment_id=appointment.id,
            status=VisitStatus.OPEN,
            chief_complaint="Sample complaint",
            findings=None,
            diagnosis="Sample diagnosis",
            notes=None,
            vitals=Vitals.empty(),
            revision=1,
            started_at=starts,
            completed_at=None,
            locked_at=None,
            created_by=side.doctor_user.id,
            created_at=starts,
            updated_at=starts,
        )
        staff.visits.add(visit)
        visit.complete(starts + timedelta(minutes=10))
        staff.visits.update(visit)
        uow.commit()
    return visit.id


def _prescribed(
    uow_factory: UowFactory, world: World, patient_id: str, days_ago: int, follow_up_after: int
) -> None:
    """A visit ``days_ago`` with an issued prescription whose follow-up is days after it."""
    visit_id = _seen(uow_factory, world.a, patient_id, days_ago)
    with uow_factory() as uow:
        clinic = uow.clinics.get(world.a.clinic.id)
        staff = uow.tenant(world.a.clinic.id)
        visit = staff.visits.get(visit_id)
        doctor = staff.doctors.get(world.a.doctor.id)
        patient = staff.patients.get(UUID(patient_id))
        assert clinic is not None and visit is not None
        assert doctor is not None and patient is not None
        then = visit.started_at
        day = then.astimezone(ZoneInfo(clinic.timezone)).date()
        rx = Prescription.first_draft(
            visit, id=new_id(), created_by=world.a.doctor_user.id, now=then
        )
        rx.replace_body(
            items=[PrescriptionItem.create(id=new_id(), position=1, medicine_name="Tab Z")],
            advice=Advice(),
            follow_up_date=day + timedelta(days=follow_up_after),
            seen_revision=1,
            today=day,
            now=then,
        )
        staff.prescriptions.add(rx)
        rx.issue(
            doctor=doctor,
            clinic=clinic,
            language=patient.language,
            may_message=False,
            seen_revision=2,
            today=day,
            now=then,
        )
        staff.prescriptions.update(rx)
        uow.commit()


def _recent(client: FlaskClient, query: str = "") -> dict[str, Any]:
    resp = client.get(URL + query)
    assert resp.status_code == 200, resp.get_json()
    assert resp.headers["Cache-Control"] == "no-store"
    body: dict[str, Any] = resp.get_json()
    return body


def _names(group: dict[str, Any]) -> list[tuple[str, int]]:
    return [(p["full_name"], p["visits"]) for p in group["patients"]]


def test_m10_p5a_the_week_grouped_by_doctor_latest_first(
    world: World, uow_factory: UowFactory
) -> None:
    other = a_doctor(world.a.clinic.id, display_name="Dr. Beta Sample")
    with uow_factory() as uow:
        uow.tenant(world.a.clinic.id).doctors.add(other)
        uow.commit()
    desk = world.client_for(world.a.desk)
    asha, bina, chetan = (_patient(desk, n) for n in ("Asha Rao", "Bina Shah", "Chetan Iyer"))
    _seen(uow_factory, world.a, asha, 5)
    _seen(uow_factory, world.a, asha, 2)
    _seen(uow_factory, world.a, bina, 1)
    _seen(uow_factory, world.a, chetan, 3, doctor_id=other.id)
    _seen(uow_factory, world.a, chetan, 12)  # outside the week

    body = _recent(desk)
    assert body["days"] == 7
    assert [g["doctor"]["display_name"] for g in body["groups"]] == [
        "Dr. Alpha Sample",
        "Dr. Beta Sample",
    ]
    alpha, beta = body["groups"]
    assert _names(alpha) == [("Bina Shah", 1), ("Asha Rao", 2)]
    assert _names(beta) == [("Chetan Iyer", 1)]
    assert alpha["more"] is False and alpha["doctor"]["id"] == str(world.a.doctor.id)
    first = alpha["patients"][0]
    assert first["id"] == bina and first["code"] and first["last_visit_at"]
    # Who and when, never what.
    assert "Sample complaint" not in str(body) and "Sample diagnosis" not in str(body)

    # What the desk acts on: nothing yet.
    assert {(p["next_follow_up"], p["due_paise"]) for p in alpha["patients"]} == {(None, 0)}

    # A fortnight: Chetan's older visit with Dr. Alpha counts too.
    wider = _recent(desk, "?days=14")
    assert _names(wider["groups"][0]) == [("Bina Shah", 1), ("Asha Rao", 2), ("Chetan Iyer", 1)]


def test_m10_p5a_each_patient_carries_the_follow_up_ahead_and_the_dues(
    world: World, uow_factory: UowFactory
) -> None:
    desk = world.client_for(world.a.desk)
    asha, bina = _patient(desk, "Asha Rao"), _patient(desk, "Bina Shah")
    _prescribed(uow_factory, world, asha, 3, follow_up_after=7)
    _seen(uow_factory, world.a, bina, 2)
    _issued(desk, bina, 50000)

    [group] = _recent(desk)["groups"]
    by_name = {p["full_name"]: p for p in group["patients"]}
    seen_on = (datetime.now(UTC) - timedelta(days=3, hours=1)).astimezone(KOLKATA).date()
    assert by_name["Asha Rao"]["next_follow_up"] == (seen_on + timedelta(days=7)).isoformat()
    assert (by_name["Asha Rao"]["due_paise"], by_name["Bina Shah"]["due_paise"]) == (0, 50000)
    assert by_name["Bina Shah"]["next_follow_up"] is None


def test_m10_p5a_a_quiet_week_has_no_groups(world: World, uow_factory: UowFactory) -> None:
    desk = world.client_for(world.a.desk)
    _seen(uow_factory, world.a, _patient(desk, "Asha Rao"), 20)
    assert _recent(desk)["groups"] == []
    assert len(_recent(desk, "?days=30")["groups"]) == 1


def test_m10_p5a_days_must_be_1_to_30(world: World) -> None:
    desk = world.client_for(world.a.desk)
    for bad in ("0", "31", "week"):
        resp = desk.get(f"{URL}?days={bad}")
        assert resp.status_code == 422, bad
        assert resp.get_json()["error"]["code"] == "REQ_VALIDATION_FAILED"
    assert world.anonymous().get(URL).status_code == 401
    assert world.client_for(world.ops).get(URL).status_code == 403


def test_nfr_08_m10_p5a_another_clinics_patients_never_appear(
    world: World, uow_factory: UowFactory
) -> None:
    owner_b = world.client_for(world.b.owner)
    _seen(uow_factory, world.b, _patient(owner_b, "Bina Shah"), 1)

    assert _recent(world.client_for(world.a.desk))["groups"] == []
    [group] = _recent(owner_b)["groups"]
    assert _names(group) == [("Bina Shah", 1)]

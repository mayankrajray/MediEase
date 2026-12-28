"""Tenancy isolation over HTTP (NFR-08, spec R8, AC3).

The repository suite proves clinic A's scope cannot reach clinic B's rows.
This one proves the same through the whole stack, for the requests a browser
actually makes, and keeps itself honest: ``test_every_clinic_route_with_an_id``
fails when a new clinic endpoint takes a resource ID without a cross-clinic
case here, so the guard cannot be forgotten (CLAUDE.md "Tenancy isolation is a
permanent test suite").
"""

from __future__ import annotations

import io
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, timedelta
from uuid import uuid4

import pytest
from flask.testing import FlaskClient
from werkzeug.test import TestResponse

from mediease_api.delivery.http.access import Access, policy_of
from tests.booking_helpers import offers, request_in, staff_session_after
from tests.conftest import World
from tests.integration.test_portal_http import portal_csrf
from tests.portal_helpers import portal_client
from tests.sessions_now import running_session

# A date well inside the 180-day horizon whatever day the suite runs (M3-P1 exceptions).
_FAR_DATE = (date.today() + timedelta(days=30)).isoformat()


# M6d-P6: a body that _call sends as a multipart upload of a small synthetic PDF.
UPLOAD: dict[str, object] = {"file": "<multipart>"}
_PDF = b"%PDF-1.7 synthetic report"


# Rule -> a URL naming a resource of clinic B. Requested by clinic A's owner,
# each must answer 404 as if it did not exist.
CROSS_TENANT_CASES: dict[str, Callable[[World], str]] = {
    "/api/v1/clinic/doctors/<uuid:doctor_id>": lambda w: f"/api/v1/clinic/doctors/{w.b.doctor.id}",
    # M6c-P4 (R53): the owner's visibility switch.
    "/api/v1/clinic/listing/doctors/<uuid:doctor_id>": lambda w: (
        f"/api/v1/clinic/listing/doctors/{w.b.doctor.id}"
    ),
    # M6d-P1 (billing R7): the fee schedule, with clinic B's own service.
    "/api/v1/clinic/fees/services/<uuid:service_id>": lambda w: (
        f"/api/v1/clinic/fees/services/{_service_of_b(w)}"
    ),
    "/api/v1/clinic/fees/services/<uuid:service_id>/doctors/<uuid:doctor_id>": lambda w: (
        f"/api/v1/clinic/fees/services/{_service_of_b(w)}/doctors/{w.b.doctor.id}"
    ),
    "/api/v1/clinic/listing/doctors/<uuid:doctor_id>/profile": lambda w: (
        f"/api/v1/clinic/listing/doctors/{w.b.doctor.id}/profile"
    ),
    # M6d-P2 (billing R21): clinic B's bills.
    "/api/v1/clinic/bills/<uuid:bill_id>": lambda w: _bill_of_b(w),
    # M8-P5: clinic B's issued MediEase invoice.
    "/api/v1/clinic/invoices/<uuid:invoice_id>": lambda w: _invoice_of_b(w),
    "/api/v1/clinic/invoices/<uuid:invoice_id>/invoice.pdf": lambda w: (
        f"{_invoice_of_b(w)}/invoice.pdf"
    ),
    # M8 credit notes: clinic B's cancelled invoice's credit note.
    "/api/v1/clinic/invoices/<uuid:invoice_id>/credit-note.pdf": lambda w: (
        f"{_invoice_of_b(w, cancelled=True)}/credit-note.pdf"
    ),
    "/api/v1/clinic/bills/<uuid:bill_id>/issue": lambda w: f"{_bill_of_b(w)}/issue",
    "/api/v1/clinic/bills/<uuid:bill_id>/credit-notes": lambda w: (
        f"{_bill_of_b(w, issued=True)}/credit-notes"
    ),
    # M6d-P3: payments on clinic B's bill.
    "/api/v1/clinic/bills/<uuid:bill_id>/payments": lambda w: (
        f"{_bill_of_b(w, issued=True)}/payments"
    ),
    "/api/v1/clinic/bills/<uuid:bill_id>/payments/<uuid:payment_id>/void": lambda w: _payment_of_b(
        w
    ),
    # M6d-P4: clinic B's printed bill and its receipt link.
    "/api/v1/clinic/bills/<uuid:bill_id>/receipt.pdf": lambda w: (
        f"{_bill_of_b(w, issued=True)}/receipt.pdf"
    ),
    "/api/v1/clinic/bills/<uuid:bill_id>/link": lambda w: f"{_bill_of_b(w, issued=True)}/link",
    "/api/v1/clinic/bills/<uuid:bill_id>/link/reset": lambda w: _locked_receipt_link(w),
    "/api/v1/clinic/staff/<uuid:membership_id>": lambda w: _staff_url(w),
    "/api/v1/clinic/staff/<uuid:membership_id>/resend": lambda w: _invited_staff_url(w),
    "/api/v1/patients/<uuid:patient_id>": lambda w: _patient_url(w),
    "/api/v1/patients/<uuid:patient_id>/consent": lambda w: f"{_patient_url(w)}/consent",
    "/api/v1/patients/<uuid:patient_id>/opt-out": lambda w: f"{_patient_url(w)}/opt-out",
    "/api/v1/patients/<uuid:patient_id>/opt-in": lambda w: f"{_opted_out_patient_url(w)}/opt-in",
    "/api/v1/clinic/doctors/<uuid:doctor_id>/schedule": lambda w: (
        f"/api/v1/clinic/doctors/{w.b.doctor.id}/schedule"
    ),
    "/api/v1/clinic/doctors/<uuid:doctor_id>/schedule-exceptions": lambda w: (
        f"/api/v1/clinic/doctors/{w.b.doctor.id}/schedule-exceptions"
    ),
    "/api/v1/clinic/doctors/<uuid:doctor_id>/schedule-exceptions/<uuid:exception_id>": lambda w: (
        _exception_url(w)
    ),
    "/api/v1/appointments/<uuid:appointment_id>": lambda w: _appointment_url(w),
    "/api/v1/appointments/<uuid:appointment_id>/cancel": lambda w: f"{_appointment_url(w)}/cancel",
    "/api/v1/appointments/<uuid:appointment_id>/reschedule": lambda w: (
        f"{_appointment_url(w)}/reschedule"
    ),
    "/api/v1/patients/<uuid:patient_id>/appointments": lambda w: f"{_patient_url(w)}/appointments",
    "/api/v1/appointments/<uuid:appointment_id>/transitions": lambda w: (
        f"{_appointment_url(w, today=True)}/transitions"
    ),
    "/api/v1/visits/<uuid:visit_id>": lambda w: _visit_url(w),
    "/api/v1/visits/<uuid:visit_id>/complete": lambda w: f"{_visit_url(w)}/complete",
    "/api/v1/visits/<uuid:visit_id>/addenda": lambda w: f"{_visit_url(w, completed=True)}/addenda",
    # M6d-P6 (visit-attachments R1-R10): B's visit and a report B's owner attached to it.
    "/api/v1/visits/<uuid:visit_id>/attachments": lambda w: f"{_visit_url(w)}/attachments",
    "/api/v1/visits/<uuid:visit_id>/attachments/<uuid:attachment_id>": lambda w: _attachment_of_b(
        w
    ),
    "/api/v1/visits/<uuid:visit_id>/attachments/<uuid:attachment_id>/file": lambda w: (
        f"{_attachment_of_b(w)}/file"
    ),
    "/api/v1/visits/<uuid:visit_id>/attachments/<uuid:attachment_id>/share": lambda w: (
        f"{_attachment_of_b(w)}/share"
    ),
    "/api/v1/patients/<uuid:patient_id>/visits": lambda w: f"{_patient_url(w)}/visits",
    "/api/v1/visits/<uuid:visit_id>/prescriptions": lambda w: f"{_visit_url(w)}/prescriptions",
    "/api/v1/prescriptions/<uuid:rx_id>": lambda w: _prescription_url(w),
    "/api/v1/prescriptions/<uuid:rx_id>/issue": lambda w: f"{_prescription_url(w)}/issue",
    "/api/v1/prescriptions/<uuid:rx_id>/preview": lambda w: f"{_prescription_url(w)}/preview",
    "/api/v1/prescriptions/<uuid:rx_id>/revise": lambda w: (
        f"{_prescription_url(w, issued=True)}/revise"
    ),
    "/api/v1/prescriptions/<uuid:rx_id>/pdf": lambda w: f"{_prescription_url(w, issued=True)}/pdf",
    "/api/v1/patients/<uuid:patient_id>/prescriptions": lambda w: (
        f"{_patient_url(w)}/prescriptions"
    ),
    "/api/v1/prescriptions/<uuid:rx_id>/link": lambda w: (
        f"{_prescription_url(w, issued=True)}/link"
    ),
    "/api/v1/prescriptions/<uuid:rx_id>/link/reset": lambda w: f"{_locked_link_url(w)}/reset",
    "/api/v1/prescriptions/<uuid:rx_id>/link/replace": lambda w: (
        f"{_prescription_url(w, issued=True)}/link/replace"
    ),
    "/api/v1/rx-favourites/<uuid:favourite_id>": lambda w: _library_url(w, "rx-favourites"),
    "/api/v1/rx-templates/<uuid:template_id>": lambda w: _library_url(w, "rx-templates"),
    # M5-P4: a patient's reminders and one reminder of clinic B.
    "/api/v1/patients/<uuid:patient_id>/reminders": lambda w: f"{_patient_url(w)}/reminders",
    # M5-P6: a patient's message history.
    "/api/v1/patients/<uuid:patient_id>/messages": lambda w: f"{_patient_url(w)}/messages",
    "/api/v1/reminders/<uuid:reminder_id>": lambda w: _reminder_url(w),
    # M6a-P7: one of clinic B's doctor's notifications.
    "/api/v1/notifications/<uuid:notification_id>/read": lambda w: _notification_url(w),
    # M6b-P1: a clinic B patient's portal invite, status and link.
    "/api/v1/patients/<uuid:patient_id>/portal-invite": lambda w: (
        f"{_patient_url(w)}/portal-invite"
    ),
    "/api/v1/patients/<uuid:patient_id>/portal": lambda w: f"{_patient_url(w)}/portal",
    "/api/v1/patients/<uuid:patient_id>/portal-link": lambda w: (
        f"{_linked_patient_url(w)}/portal-link"
    ),
    # M6b-P5: a booking request clinic B received; clinic A can neither see nor answer it.
    "/api/v1/booking-requests/<uuid:request_id>/candidates": lambda w: (
        f"{_request_url(w)}/candidates"
    ),
    "/api/v1/booking-requests/<uuid:request_id>/accept": lambda w: f"{_request_url(w)}/accept",
    "/api/v1/booking-requests/<uuid:request_id>/decline": lambda w: f"{_request_url(w)}/decline",
    "/api/v1/booking-requests/<uuid:request_id>/propose": lambda w: _proposable_url(w),
    # M6b-P6: clinic B's appointment's live token link.
    "/api/v1/appointments/<uuid:appointment_id>/live-link": lambda w: (
        f"{_appointment_url(w)}/live-link"
    ),
}

# Clinical writes need CLINICAL_WRITE and the visit's doctor (prescriptions spec §2), so these
# rules are tried by each clinic's doctor instead of its owner (an owner would get a 403 first).
AS_DOCTOR = {
    "/api/v1/visits/<uuid:visit_id>/complete",
    "/api/v1/visits/<uuid:visit_id>/addenda",
    "/api/v1/visits/<uuid:visit_id>/attachments/<uuid:attachment_id>/share",
    "/api/v1/visits/<uuid:visit_id>/prescriptions",
    "/api/v1/prescriptions/<uuid:rx_id>/issue",
    "/api/v1/prescriptions/<uuid:rx_id>/revise",
    "/api/v1/rx-favourites/<uuid:favourite_id>",
    "/api/v1/rx-templates/<uuid:template_id>",
    # M6a-P7: a notification is its recipient's; B's doctor is told of the owner's booking.
    "/api/v1/notifications/<uuid:notification_id>/read",
}

# Methods a cross-tenant case must use (default GET), with the body to send: fixed, or built
# from clinic B's data after the URL (a reschedule needs another of B's sessions).
Body = dict[str, object] | Callable[[World], dict[str, object]]
CROSS_TENANT_WRITES: dict[str, tuple[str, Body]] = {
    "/api/v1/clinic/listing/doctors/<uuid:doctor_id>": ("PUT", {"visible": False}),
    "/api/v1/clinic/listing/doctors/<uuid:doctor_id>/profile": ("PUT", {"languages": []}),
    "/api/v1/clinic/fees/services/<uuid:service_id>": ("PATCH", {"default_price_paise": 100}),
    "/api/v1/clinic/bills/<uuid:bill_id>/issue": ("POST", {}),
    "/api/v1/clinic/bills/<uuid:bill_id>/credit-notes": ("POST", {"reason": "Wrong line"}),
    "/api/v1/clinic/bills/<uuid:bill_id>/payments": (
        "POST",
        {"mode": "CASH", "amount_paise": 100},
    ),
    "/api/v1/clinic/bills/<uuid:bill_id>/payments/<uuid:payment_id>/void": (
        "POST",
        {"reason": "Wrong amount"},
    ),
    "/api/v1/clinic/bills/<uuid:bill_id>/link/reset": ("POST", {}),
    "/api/v1/clinic/fees/services/<uuid:service_id>/doctors/<uuid:doctor_id>": (
        "PUT",
        {"price_paise": 100},
    ),
    "/api/v1/appointments/<uuid:appointment_id>/cancel": ("POST", {"reason": "PATIENT_REQUEST"}),
    "/api/v1/appointments/<uuid:appointment_id>/transitions": (
        "POST",
        {"from": "BOOKED", "to": "ARRIVED"},
    ),
    "/api/v1/appointments/<uuid:appointment_id>/reschedule": (
        "POST",
        lambda w: {"session_id": _session_of_b(w, days=32)},
    ),
    "/api/v1/clinic/staff/<uuid:membership_id>": ("PATCH", {"role": "DOCTOR"}),
    "/api/v1/clinic/staff/<uuid:membership_id>/resend": ("POST", {}),
    "/api/v1/visits/<uuid:visit_id>/complete": ("POST", {}),
    "/api/v1/visits/<uuid:visit_id>/addenda": ("POST", {"body": "seen again"}),
    "/api/v1/visits/<uuid:visit_id>/attachments": ("POST", UPLOAD),
    "/api/v1/visits/<uuid:visit_id>/attachments/<uuid:attachment_id>": ("DELETE", {}),
    "/api/v1/visits/<uuid:visit_id>/attachments/<uuid:attachment_id>/share": (
        "PUT",
        {"shared": True},
    ),
    "/api/v1/visits/<uuid:visit_id>/prescriptions": ("POST", {}),
    "/api/v1/prescriptions/<uuid:rx_id>/issue": ("POST", {"revision": 2}),
    "/api/v1/prescriptions/<uuid:rx_id>/revise": ("POST", {}),
    "/api/v1/prescriptions/<uuid:rx_id>/link/reset": ("POST", {}),
    "/api/v1/prescriptions/<uuid:rx_id>/link/replace": ("POST", {}),
    "/api/v1/rx-favourites/<uuid:favourite_id>": (
        "PUT",
        {"revision": 1, "name": "Tab Y usual", "item": {"medicine_name": "Tab Y"}},
    ),
    "/api/v1/patients/<uuid:patient_id>/consent": ("PUT", {"whatsapp": True, "sms": False}),
    "/api/v1/patients/<uuid:patient_id>/opt-out": ("POST", {}),
    "/api/v1/patients/<uuid:patient_id>/opt-in": ("POST", {"whatsapp": True, "sms": False}),
    "/api/v1/clinic/doctors/<uuid:doctor_id>/schedule-exceptions": (
        "POST",
        {"kind": "LEAVE", "on_date": _FAR_DATE},
    ),
    "/api/v1/clinic/doctors/<uuid:doctor_id>/schedule-exceptions/<uuid:exception_id>": (
        "DELETE",
        {},
    ),
    "/api/v1/reminders/<uuid:reminder_id>": ("PATCH", {"cancel": True}),
    "/api/v1/notifications/<uuid:notification_id>/read": ("POST", {}),
    "/api/v1/patients/<uuid:patient_id>/portal-invite": ("POST", {}),
    "/api/v1/booking-requests/<uuid:request_id>/accept": (
        "POST",
        {"new_patient": {"sex": "FEMALE", "age_years": 30}},
    ),
    "/api/v1/booking-requests/<uuid:request_id>/decline": ("POST", {"reason": "PLEASE_CALL"}),
    "/api/v1/booking-requests/<uuid:request_id>/propose": ("POST", lambda w: _PROPOSALS[id(w)]),
    "/api/v1/patients/<uuid:patient_id>/portal-link": ("DELETE", {}),
}

# M9-P3: the other methods of the same URLs (a URL above is tried by one method only). Each:
# a URL (None: the rule's case above), the body, and whether each clinic's doctor calls it.
UrlOf = Callable[[World], str] | None
MORE_METHODS: dict[tuple[str, str], tuple[UrlOf, Body, bool]] = {
    ("/api/v1/clinic/bills/<uuid:bill_id>", "PUT"): (
        None,
        {"lines": [{"description": "Dressing", "unit_price_paise": 20000}]},
        False,
    ),
    ("/api/v1/clinic/bills/<uuid:bill_id>", "DELETE"): (None, {}, False),
    ("/api/v1/clinic/doctors/<uuid:doctor_id>", "PATCH"): (
        None,
        {"specialty": "General medicine"},
        False,
    ),
    ("/api/v1/clinic/doctors/<uuid:doctor_id>/schedule", "PUT"): (None, {"blocks": []}, False),
    ("/api/v1/patients/<uuid:patient_id>", "PATCH"): (None, {"full_name": "Beta Patient"}, False),
    ("/api/v1/patients/<uuid:patient_id>/reminders", "POST"): (
        lambda w: f"{_consented_patient_url(w)}/reminders",
        lambda w: {
            "doctor_id": str(w.b.doctor.id),
            "follow_up_date": (date.today() + timedelta(days=10)).isoformat(),
        },
        False,
    ),
    ("/api/v1/prescriptions/<uuid:rx_id>", "PUT"): (
        None,
        {"revision": 2, "items": [{"medicine_name": "Tab Y"}]},
        True,
    ),
    ("/api/v1/prescriptions/<uuid:rx_id>", "DELETE"): (None, {}, True),
    ("/api/v1/rx-favourites/<uuid:favourite_id>", "DELETE"): (None, {}, True),
    ("/api/v1/rx-templates/<uuid:template_id>", "PUT"): (
        None,
        {"revision": 1, "name": "Tab Y usual", "items": [{"medicine_name": "Tab Y"}]},
        True,
    ),
    ("/api/v1/rx-templates/<uuid:template_id>", "DELETE"): (None, {}, True),
    ("/api/v1/visits/<uuid:visit_id>", "PATCH"): (None, {"revision": 1}, True),
    ("/api/v1/visits/<uuid:visit_id>/attachments", "GET"): (None, {}, False),
}


@dataclass(frozen=True)
class ForeignIds:
    """Clinic A's own patient and booking request, and IDs that belong to clinic B."""

    patient_a: str
    request_a: str
    patient_b: str
    session_b: str
    appointment_b: str
    service_b: str
    doctor_b: str
    user_b: str

    @property
    def of_b(self) -> tuple[str, ...]:
        return (
            self.patient_b,
            self.session_b,
            self.appointment_b,
            self.service_b,
            self.doctor_b,
            self.user_b,
        )


_LINE = [{"description": "Dressing", "unit_price_paise": 100}]
_LATER = (date.today() + timedelta(days=10)).isoformat()
Probe = tuple[str, str, dict[str, object] | None, int]
# M9-P3: clinic A's own routes, sent clinic B's IDs in the body or the query string, with the
# answer each gives (a refusal, or an empty read). A name starting "doctor:" is A's doctor calling.
FOREIGN_IDS: dict[str, Callable[[ForeignIds], Probe]] = {
    "book B's patient": lambda i: (
        "POST",
        "/api/v1/appointments",
        {"session_id": i.session_b, "patient_id": i.patient_b},
        404,
    ),
    "book A's patient in B's session": lambda i: (
        "POST",
        "/api/v1/appointments",
        {"session_id": i.session_b, "patient_id": i.patient_a},
        404,
    ),
    "walk in with B's doctor": lambda i: (
        "POST",
        "/api/v1/queue/walk-ins",
        {"doctor_id": i.doctor_b, "patient_id": i.patient_a},
        404,
    ),
    "bill B's patient": lambda i: (
        "POST",
        "/api/v1/clinic/bills",
        {"patient_id": i.patient_b, "lines": _LINE},
        404,
    ),
    "bill with B's doctor": lambda i: (
        "POST",
        "/api/v1/clinic/bills",
        {"patient_id": i.patient_a, "doctor_id": i.doctor_b, "lines": _LINE},
        404,
    ),
    "bill B's service": lambda i: (
        "POST",
        "/api/v1/clinic/bills",
        {"patient_id": i.patient_a, "lines": [{"service_id": i.service_b}]},
        422,
    ),
    "remind with B's doctor": lambda i: (
        "POST",
        f"/api/v1/patients/{i.patient_a}/reminders",
        {"doctor_id": i.doctor_b, "follow_up_date": _LATER},
        404,
    ),
    "doctor: start a visit on B's appointment": lambda i: (
        "POST",
        "/api/v1/visits",
        {"appointment_id": i.appointment_b},
        404,
    ),
    "invite an owner as B's doctor": lambda i: (
        "POST",
        "/api/v1/clinic/staff",
        {"full_name": "X", "role": "OWNER", "phone": "9000000072", "doctor_id": i.doctor_b},
        422,
    ),
    "add a doctor as B's user": lambda i: (
        "POST",
        "/api/v1/clinic/doctors",
        {
            "display_name": "Dr X",
            "qualification": "MBBS",
            "registration_number": "TEST-1",
            "registration_council": "Test Council",
            "user_id": i.user_b,
        },
        422,
    ),
    "accept a request as B's patient": lambda i: (
        "POST",
        f"/api/v1/booking-requests/{i.request_a}/accept",
        {"patient_id": i.patient_b},
        404,
    ),
    "sessions of B's doctor": lambda i: (
        "GET",
        f"/api/v1/sessions?date={_LATER}&doctor_id={i.doctor_b}",
        None,
        404,
    ),
    "queue of B's doctor": lambda i: ("GET", f"/api/v1/queue?doctor_id={i.doctor_b}", None, 404),
    "bookings to move of B's doctor": lambda i: (
        "GET",
        f"/api/v1/appointments/to-move?doctor_id={i.doctor_b}",
        None,
        200,
    ),
    "bills of B's patient": lambda i: (
        "GET",
        f"/api/v1/clinic/bills?patient_id={i.patient_b}",
        None,
        200,
    ),
    "dues of B's patient": lambda i: (
        "GET",
        f"/api/v1/clinic/dues?patient_id={i.patient_b}",
        None,
        200,
    ),
    "follow-ups of B's doctor": lambda i: (
        "GET",
        f"/api/v1/follow-ups/pending?doctor_id={i.doctor_b}",
        None,
        200,
    ),
    "audit events of B's owner": lambda i: (
        "GET",
        f"/api/v1/audit-events?actor_user_id={i.user_b}",
        None,
        200,
    ),
}


def _foreign_ids(world: World) -> ForeignIds:
    owner_a = world.client_for(world.a.owner)
    csrf = owner_a.get_cookie("me_csrf", path="/")
    assert csrf is not None
    headers = {"X-CSRF-Token": csrf.value}
    created = owner_a.post(
        "/api/v1/patients",
        json={
            "full_name": "Alpha Pat",
            "phone": "9000000071",
            "sex": "UNDISCLOSED",
            "age_years": 30,
        },
        headers=headers,
    )
    assert created.status_code == 201, created.get_json()
    patient_a = created.get_json()["id"]
    consent = owner_a.put(
        f"/api/v1/patients/{patient_a}/consent",
        json={"whatsapp": True, "sms": False},
        headers=headers,
    )
    assert consent.status_code == 200, consent.get_json()
    appointment = _appointment_url(world)
    owner_b, _ = _owner_of_b(world)
    _, request_a = request_in(world, world.a, f"alpha.req.{uuid4().hex[:10]}@example.test")
    return ForeignIds(
        patient_a=patient_a,
        request_a=str(request_a),
        patient_b=owner_b.get(appointment).get_json()["patient_id"],
        session_b=_session_of_b(world, days=33),
        appointment_b=appointment.rsplit("/", 1)[1],
        service_b=_service_of_b(world),
        doctor_b=str(world.b.doctor.id),
        user_b=str(world.b.owner.id),
    )


def _consented_patient_url(world: World) -> str:
    """Clinic B's patient with WhatsApp consent, so clinic B may schedule a reminder."""
    url = _patient_url(world)
    owner_of_b, headers = _owner_of_b(world)
    consent = owner_of_b.put(
        f"{url}/consent", json={"whatsapp": True, "sms": False}, headers=headers
    )
    assert consent.status_code == 200, consent.get_json()
    return url


# Patients have their own read and write cross-clinic cases in integration/test_patients_http.py;
# this suite reads one by ID so the "every route with an ID" guard below stays complete.


def _exception_url(world: World) -> str:
    """Clinic B's leave for its doctor, which clinic A must not be able to remove."""
    owner_of_b = world.client_for(world.b.owner)
    csrf = owner_of_b.get_cookie("me_csrf", path="/")
    assert csrf is not None
    base = f"/api/v1/clinic/doctors/{world.b.doctor.id}/schedule-exceptions"
    created = owner_of_b.post(
        base,
        json={"kind": "LEAVE", "on_date": (date.today() + timedelta(days=31)).isoformat()},
        headers={"X-CSRF-Token": csrf.value},
    )
    assert created.status_code == 201, created.get_json()
    return f"{base}/{created.get_json()['exception']['id']}"


def _reminder_url(world: World) -> str:
    """A scheduled reminder of clinic B's patient (consent recorded first)."""
    url = _patient_url(world)
    owner_of_b, headers = _owner_of_b(world)
    consent = owner_of_b.put(
        f"{url}/consent", json={"whatsapp": True, "sms": False}, headers=headers
    )
    assert consent.status_code == 200, consent.get_json()
    created = owner_of_b.post(
        f"{url}/reminders",
        json={
            "doctor_id": str(world.b.doctor.id),
            "follow_up_date": (date.today() + timedelta(days=10)).isoformat(),
        },
        headers=headers,
    )
    assert created.status_code == 201, created.get_json()
    return f"/api/v1/reminders/{created.get_json()['id']}"


def _notification_url(world: World) -> str:
    """The notification B's doctor gets when B's owner books with them (M6a-P7)."""
    _appointment_url(world)
    items = world.client_for(world.b.doctor_user).get("/api/v1/notifications").get_json()["items"]
    assert items, "the doctor should have been told of the booking"
    return f"/api/v1/notifications/{items[0]['id']}/read"


def _owner_of_b(world: World) -> tuple[FlaskClient, dict[str, str]]:
    client = world.client_for(world.b.owner)
    csrf = client.get_cookie("me_csrf", path="/")
    assert csrf is not None
    return client, {"X-CSRF-Token": csrf.value}


def _service_of_b(world: World) -> str:
    """M6d-P1: one of clinic B's services, added by B's owner if it has none."""
    client, headers = _owner_of_b(world)
    services = client.get("/api/v1/clinic/fees").get_json()["services"]
    if not services:
        resp = client.post(
            "/api/v1/clinic/fees/services",
            json={"name": "Consultation", "kind": "CONSULTATION", "default_price_paise": 50000},
            headers=headers,
        )
        assert resp.status_code == 201, resp.get_json()
        services = resp.get_json()["services"]
    return str(services[0]["id"])


def _invoice_of_b(world: World, *, cancelled: bool = False) -> str:
    """M8-P5: an issued invoice of clinic B, drafted and issued by ops (and cancelled with a
    credit note)."""
    ops = world.client_for(world.ops)
    csrf = ops.get_cookie("me_csrf", path="/")
    headers = {"X-CSRF-Token": csrf.value} if csrf is not None else {}
    drafted = ops.post(
        f"/api/v1/ops/clinics/{world.b.clinic.id}/invoices",
        json={"period": "2026-11"},
        headers=headers,
    )
    assert drafted.status_code == 201, drafted.get_json()
    invoice_id = drafted.get_json()["id"]
    issued = ops.post(f"/api/v1/ops/invoices/{invoice_id}/issue", headers=headers)
    assert issued.status_code == 200, issued.get_json()
    if cancelled:
        done = ops.post(
            f"/api/v1/ops/invoices/{invoice_id}/cancel",
            json={"reason": "Charged on the wrong plan"},
            headers=headers,
        )
        assert done.status_code == 200, done.get_json()
    return f"/api/v1/clinic/invoices/{invoice_id}"


def _bill_of_b(world: World, *, issued: bool = False) -> str:
    """M6d-P2: a draft (or issued) bill of clinic B's patient, by B's owner."""
    client, headers = _owner_of_b(world)
    patient_id = _patient_url(world).rsplit("/", 1)[1]
    drafted = client.post(
        "/api/v1/clinic/bills",
        json={
            "patient_id": patient_id,
            "lines": [{"description": "Dressing", "unit_price_paise": 20000}],
        },
        headers=headers,
    )
    assert drafted.status_code == 201, drafted.get_json()
    url = f"/api/v1/clinic/bills/{drafted.get_json()['id']}"
    if issued:
        assert client.post(f"{url}/issue", headers=headers).status_code == 200
    return url


def _payment_of_b(world: World) -> str:
    """M6d-P3: a cash payment on clinic B's issued bill, by B's owner."""
    client, headers = _owner_of_b(world)
    url = _bill_of_b(world, issued=True)
    paid = client.post(
        f"{url}/payments", json={"mode": "CASH", "amount_paise": 500}, headers=headers
    )
    assert paid.status_code == 201, paid.get_json()
    return f"{url}/payments/{paid.get_json()['payments'][0]['id']}/void"


def _attachment_of_b(world: World) -> str:
    """M6d-P6: a report B's owner attached to B's visit (so B's owner may delete it)."""
    client, headers = _owner_of_b(world)
    visit = _visit_url(world)
    added = client.post(
        f"{visit}/attachments",
        data={"file": (io.BytesIO(_PDF), "report.pdf")},
        content_type="multipart/form-data",
        headers=headers,
    )
    assert added.status_code == 201, added.get_json()
    return f"{visit}/attachments/{added.get_json()['id']}"


def _locked_receipt_link(world: World) -> str:
    """M6d-P4: clinic B's receipt link after five wrong answers, so a reset is valid for B."""
    client, _ = _owner_of_b(world)
    url = f"{_bill_of_b(world, issued=True)}/link"
    token = client.get(url).get_json()["url"].rsplit("/r/", 1)[1]
    for _ in range(5):
        world.anonymous().post(f"/api/v1/public/links/{token}/verify", json={"phone_last4": "0000"})
    assert client.get(url).get_json()["locked"] is True
    return f"{url}/reset"


def _session_of_b(world: World, *, days: int) -> str:
    """A token session of clinic B's doctor ``days`` ahead (every weekday has a block)."""
    client, headers = _owner_of_b(world)
    schedule = client.get(f"/api/v1/clinic/doctors/{world.b.doctor.id}/schedule").get_json()
    if not schedule["blocks"]:
        blocks = [
            {"weekday": d, "start_time": "10:00", "end_time": "13:00", "capacity": 12}
            for d in range(7)
        ]
        resp = client.put(
            f"/api/v1/clinic/doctors/{world.b.doctor.id}/schedule",
            json={"blocks": blocks},
            headers=headers,
        )
        assert resp.status_code == 200, resp.get_json()
    on_date = (date.today() + timedelta(days=days)).isoformat()
    sessions = client.get(f"/api/v1/sessions?date={on_date}&doctor_id={world.b.doctor.id}")
    return str(sessions.get_json()["items"][0]["id"])


def _appointment_url(world: World, *, today: bool = False) -> str:
    """Clinic B's booked appointment for its own patient, which clinic A must not reach."""
    client, headers = _owner_of_b(world)
    patient_id = _patient_url(world).rsplit("/", 1)[1]
    # Today's queue needs a session running now (tests/sessions_now.py).
    session_id = (
        running_session(client, world.b.doctor.id)["id"] if today else _session_of_b(world, days=30)
    )
    booked = client.post(
        "/api/v1/appointments",
        json={"session_id": session_id, "patient_id": patient_id},
        headers=headers,
    )
    assert booked.status_code == 201, booked.get_json()
    return f"/api/v1/appointments/{booked.get_json()['id']}"


def _visit_url(world: World, *, completed: bool = False) -> str:
    """Clinic B's visit, started by B's doctor in a session running now."""
    client, headers = _owner_of_b(world)
    appointment = _appointment_url(world, today=True)
    for seen, to in (("BOOKED", "ARRIVED"), ("ARRIVED", "IN_CONSULTATION")):
        moved = client.post(
            f"{appointment}/transitions", json={"from": seen, "to": to}, headers=headers
        )
        assert moved.status_code == 200, moved.get_json()
    doctor = world.client_for(world.b.doctor_user)
    csrf = doctor.get_cookie("me_csrf", path="/")
    assert csrf is not None
    doctor_headers = {"X-CSRF-Token": csrf.value}
    started = doctor.post(
        "/api/v1/visits",
        json={"appointment_id": appointment.rsplit("/", 1)[1]},
        headers=doctor_headers,
    )
    assert started.status_code == 201, started.get_json()
    url = f"/api/v1/visits/{started.get_json()['id']}"
    if completed:
        assert doctor.post(f"{url}/complete", headers=doctor_headers).status_code == 200
    return url


def _prescription_url(world: World, *, issued: bool = False) -> str:
    """Clinic B's draft (one medicine, revision 2), or issued, by B's doctor."""
    visit = _visit_url(world)
    doctor = world.client_for(world.b.doctor_user)
    csrf = doctor.get_cookie("me_csrf", path="/")
    assert csrf is not None
    headers = {"X-CSRF-Token": csrf.value}
    created = doctor.post(f"{visit}/prescriptions", headers=headers)
    assert created.status_code == 201, created.get_json()
    url = f"/api/v1/prescriptions/{created.get_json()['id']}"
    body = {"revision": 1, "items": [{"medicine_name": "Tab Y"}]}
    assert doctor.put(url, json=body, headers=headers).status_code == 200
    if issued:
        resp = doctor.post(f"{url}/issue", json={"revision": 2}, headers=headers)
        assert resp.status_code == 200, resp.get_json()
    return url


def _locked_link_url(world: World) -> str:
    """Clinic B's prescription link after five wrong answers, so a reset is valid for B."""
    rx = _prescription_url(world, issued=True)
    client, _ = _owner_of_b(world)
    url = f"{rx}/link"
    token = client.get(url).get_json()["url"].rsplit("/p/", 1)[1]
    for _ in range(5):
        world.anonymous().post(f"/api/v1/public/links/{token}/verify", json={"phone_last4": "0000"})
    assert client.get(url).get_json()["locked"] is True
    return url


def _library_url(world: World, kind: str) -> str:
    """Clinic B's doctor's favourite or template."""
    doctor = world.client_for(world.b.doctor_user)
    csrf = doctor.get_cookie("me_csrf", path="/")
    assert csrf is not None
    body: dict[str, object] = {"name": "Tab Y usual"}
    body.update(
        {"item": {"medicine_name": "Tab Y"}}
        if kind == "rx-favourites"
        else {"items": [{"medicine_name": "Tab Y"}]}
    )
    created = doctor.post(f"/api/v1/{kind}", json=body, headers={"X-CSRF-Token": csrf.value})
    assert created.status_code == 201, created.get_json()
    return f"/api/v1/{kind}/{created.get_json()['id']}"


def _staff_url(world: World) -> str:
    """Clinic B's front-desk membership, which clinic A must not be able to reach."""
    owner_of_b = world.client_for(world.b.owner)
    staff = owner_of_b.get("/api/v1/clinic/staff").get_json()["items"]
    membership_id = next(m["membership_id"] for m in staff if m["full_name"] == "Beta Front_Desk")
    return f"/api/v1/clinic/staff/{membership_id}"


def _invited_staff_url(world: World) -> str:
    """The resend URL of somebody clinic B has invited by phone (M6a-P5: resend needs INVITED)."""
    owner_of_b = world.client_for(world.b.owner)
    csrf = owner_of_b.get_cookie("me_csrf", path="/")
    assert csrf is not None
    invited = owner_of_b.post(
        "/api/v1/clinic/staff",
        json={"full_name": "Beta Invitee", "role": "FRONT_DESK", "phone": "9000066001"},
        headers={"X-CSRF-Token": csrf.value},
    )
    assert invited.status_code == 201, invited.get_json()
    return f"/api/v1/clinic/staff/{invited.get_json()['membership_id']}/resend"


def _patient_url(world: World) -> str:
    """A patient of clinic B, registered by B's owner, which clinic A must not be able to reach."""
    owner_of_b = world.client_for(world.b.owner)
    csrf = owner_of_b.get_cookie("me_csrf", path="/")
    assert csrf is not None
    created = owner_of_b.post(
        "/api/v1/patients",
        json={
            "full_name": "Beta Patient",
            "phone": "9000000042",
            "sex": "UNDISCLOSED",
            "date_of_birth": "1990-05-17",
        },
        headers={"X-CSRF-Token": csrf.value},
    )
    assert created.status_code == 201, created.get_json()
    return f"/api/v1/patients/{created.get_json()['id']}"


def _linked_patient_url(world: World) -> str:
    """Clinic B's patient linked to a portal account by an invite (M6b-P1)."""
    url = _patient_url(world)
    owner_of_b, headers = _owner_of_b(world)
    invite = owner_of_b.post(f"{url}/portal-invite", headers=headers)
    assert invite.status_code == 201, invite.get_json()
    token = invite.get_json()["url"].rsplit("/portal/link/", 1)[1]
    patient = portal_client(world, email="beta.patient@example.test")
    accepted = patient.post(f"/api/v1/portal/invites/{token}/accept", headers=portal_csrf(patient))
    assert accepted.status_code == 201, accepted.get_json()
    return url


def _opted_out_patient_url(world: World) -> str:
    """Clinic B's patient after an opt-out, so opting in is a valid request for clinic B."""
    url = _patient_url(world)
    owner_of_b = world.client_for(world.b.owner)
    csrf = owner_of_b.get_cookie("me_csrf", path="/")
    assert csrf is not None
    assert (
        owner_of_b.post(f"{url}/opt-out", headers={"X-CSRF-Token": csrf.value}).status_code == 200
    )
    return url


# A proposal's body names one of clinic B's sessions, found when its URL is built (per world).
_PROPOSALS: dict[int, dict[str, object]] = {}


def _request_url(world: World) -> str:
    """An open booking request of clinic B from a fresh verified account (M6b-P5)."""
    _, request_id = request_in(world, world.b, f"beta.req.{uuid4().hex[:10]}@example.test")
    return f"/api/v1/booking-requests/{request_id}"


def _proposable_url(world: World) -> str:
    """Clinic B's request and, kept on the world for the body, a later session of B to offer."""
    url = _request_url(world)
    first = offers(world, world.b)[0]
    target = staff_session_after(world, world.b, first["starts_at"])
    body: dict[str, object] = {
        "session_id": target["id"],
        "new_patient": {"sex": "FEMALE", "age_years": 30},
    }
    if target["slots"]:
        body["slot_start"] = target["slots"][0]["starts_at"]
    _PROPOSALS[id(world)] = body
    return f"{url}/propose"


def _clinic_rules_with_an_id(world: World) -> set[str]:
    return {
        rule.rule
        for rule in world.app.url_map.iter_rules()
        if "<" in rule.rule
        and (policy := policy_of(world.app.view_functions[rule.endpoint])) is not None
        and policy.access is Access.CLINIC
    }


def test_nfr_08_every_clinic_route_with_an_id_has_a_cross_tenant_case(world: World) -> None:
    assert _clinic_rules_with_an_id(world) == set(CROSS_TENANT_CASES)


def _clinic_methods_with_an_id(world: World) -> set[tuple[str, str]]:
    found: set[tuple[str, str]] = set()
    for rule in world.app.url_map.iter_rules():
        policy = policy_of(world.app.view_functions[rule.endpoint])
        if "<" in rule.rule and policy is not None and policy.access is Access.CLINIC:
            found |= {(rule.rule, m) for m in rule.methods or () if m not in {"HEAD", "OPTIONS"}}
    return found


def _covered_methods() -> set[tuple[str, str]]:
    main = {(rule, CROSS_TENANT_WRITES.get(rule, ("GET", {}))[0]) for rule in CROSS_TENANT_CASES}
    return main | set(MORE_METHODS)


def test_m9_p3_every_method_of_every_clinic_route_with_an_id_has_a_cross_tenant_case(
    world: World,
) -> None:
    """M9-P3: one URL often has several methods (GET, PUT, DELETE); each is tried, not only one."""
    assert _clinic_methods_with_an_id(world) == _covered_methods()


@pytest.mark.parametrize("key", sorted(MORE_METHODS), ids=lambda k: f"{k[1]} {k[0]}")
def test_m9_p3_nfr_08_another_clinics_resource_is_404_by_every_method(
    world: World, key: tuple[str, str]
) -> None:
    rule, method = key
    url_of, wanted, doctor = MORE_METHODS[key]
    url = (url_of or CROSS_TENANT_CASES[rule])(world)
    body = wanted(world) if callable(wanted) else wanted
    caller_a = world.client_for(world.a.doctor_user if doctor else world.a.owner)
    resp = _call(caller_a, method, url, body)
    assert resp.status_code == 404, resp.get_json()
    assert resp.get_json()["error"]["code"] == "REQ_NOT_FOUND"
    caller_b = world.client_for(world.b.doctor_user if doctor else world.b.owner)
    assert _call(caller_b, method, url, body).status_code in (200, 201, 204)


@pytest.mark.parametrize("case", sorted(FOREIGN_IDS), ids=str)
def test_m9_p3_nfr_08_clinic_bs_ids_in_a_body_or_query_reach_nothing(
    world: World, case: str
) -> None:
    """M9-P3: an ID of clinic B sent in a body or a query string, on clinic A's own route, is
    refused (no write) or matches nothing (no read): never B's data in the answer."""
    ids = _foreign_ids(world)
    method, url, body, wanted = FOREIGN_IDS[case](ids)
    client = world.client_for(world.a.doctor_user if case.startswith("doctor:") else world.a.owner)
    resp = _call(client, method, url, body or {})
    assert resp.status_code == wanted, resp.get_json()
    for foreign in ids.of_b:
        assert foreign not in resp.text
    if wanted == 200:
        assert resp.get_json().get("items", []) == []


@pytest.mark.parametrize("rule", sorted(CROSS_TENANT_CASES))
def test_ac3_nfr_08_another_clinics_resource_is_404(world: World, rule: str) -> None:
    url = CROSS_TENANT_CASES[rule](world)
    doctor = rule in AS_DOCTOR
    owner_of_a = world.client_for(world.a.doctor_user if doctor else world.a.owner)
    method, wanted = CROSS_TENANT_WRITES.get(rule, ("GET", {}))
    body = wanted(world) if callable(wanted) else wanted

    resp = _call(owner_of_a, method, url, body)
    assert resp.status_code == 404, resp.get_json()
    assert resp.get_json()["error"]["code"] == "REQ_NOT_FOUND"
    # The same URL works for its own clinic, so the 404 is the scope, not the route.
    own = world.client_for(world.b.doctor_user if doctor else world.b.owner)
    assert _call(own, method, url, body).status_code in (200, 201, 204)


def _call(client: FlaskClient, method: str, url: str, body: dict[str, object]) -> TestResponse:
    if method == "GET":
        return client.get(url)
    csrf = client.get_cookie("me_csrf", path="/")
    assert csrf is not None
    if body is UPLOAD:
        return client.post(
            url,
            data={"file": (io.BytesIO(_PDF), "report.pdf")},
            content_type="multipart/form-data",
            headers={"X-CSRF-Token": csrf.value},
        )
    return client.open(url, method=method, json=body, headers={"X-CSRF-Token": csrf.value})


def test_ac3_nfr_08_no_other_clinics_rows_appear_in_any_list(world: World) -> None:
    owner_of_a = world.client_for(world.a.owner)

    doctors = owner_of_a.get("/api/v1/clinic/doctors").get_json()["items"]
    assert [d["id"] for d in doctors] == [str(world.a.doctor.id)]
    assert str(world.b.doctor.id) not in owner_of_a.get("/api/v1/clinic/doctors").text

    staff = owner_of_a.get("/api/v1/clinic/staff").get_json()["items"]
    assert str(world.b.owner.id) not in {m["user_id"] for m in staff}
    assert all(name.startswith(("Alpha", "Multi")) for name in (m["full_name"] for m in staff))


def test_ac3_nfr_08_the_clinic_endpoint_never_returns_another_clinic(world: World) -> None:
    body = world.client_for(world.a.owner).get("/api/v1/clinic").get_json()
    assert body["id"] == str(world.a.clinic.id)
    assert body["name"] == "Alpha Sample Clinic"


def test_r8_a_cross_clinic_read_is_logged_as_tenancy_not_found(
    world: World, capsys: pytest.CaptureFixture[str]
) -> None:
    client = world.client_for(world.a.owner)
    capsys.readouterr()
    client.get(f"/api/v1/clinic/doctors/{world.b.doctor.id}")
    out = capsys.readouterr().out
    assert "tenancy.not_found" in out
    assert str(world.a.clinic.id) in out  # the scope that refused, for monitoring


def test_nfr_08_fr_aud_03_an_owner_reads_only_their_own_clinics_audit_log(world: World) -> None:
    """M6a-P8: clinic B's owner changes B's clinic; it is in B's log and never in A's."""
    owner_of_b, headers = _owner_of_b(world)
    changed = owner_of_b.patch("/api/v1/clinic", json={"city": "Beta City"}, headers=headers)
    assert changed.status_code == 200, changed.get_json()

    def updates(client: FlaskClient) -> set[str]:
        items = client.get("/api/v1/audit-events?category=SETTINGS").get_json()["items"]
        return {i["entity_id"] for i in items if i["action"] == "clinic.updated"}

    assert str(world.b.clinic.id) in updates(owner_of_b)
    assert updates(world.client_for(world.a.owner)) == set()

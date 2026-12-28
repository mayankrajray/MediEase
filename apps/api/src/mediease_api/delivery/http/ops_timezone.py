"""MediEase changes a clinic's timezone (issue #133; Q-T1..4).

| Endpoint | Access |
|---|---|
| ``PUT /api/v1/ops/clinics/{clinic_id}/timezone`` | ``@ops``: an IANA zone; audited |

Refused while the clinic has bookings today or later (Q-T1).
"""

from __future__ import annotations

from typing import Protocol
from uuid import UUID

from flask import Blueprint, Response, jsonify
from pydantic import BaseModel, ConfigDict, Field

from mediease_api.application.clinics.timezone import ChangeClinicTimezone
from mediease_api.application.context import Actor
from mediease_api.delivery.http.access import current_principal, ops
from mediease_api.delivery.http.request_info import request_info
from mediease_api.delivery.http.validation import parse_json


class TimezoneUseCases(Protocol):
    def change_clinic_timezone(self) -> ChangeClinicTimezone: ...


class TimezoneIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timezone: str = Field(min_length=1, max_length=64)


def create_ops_timezone_blueprint(use_cases: TimezoneUseCases) -> Blueprint:
    bp = Blueprint("ops_timezone", __name__, url_prefix="/api/v1")

    @bp.put("/ops/clinics/<uuid:clinic_id>/timezone")
    @ops
    def change_clinic_timezone(clinic_id: UUID) -> Response:
        body = parse_json(TimezoneIn)
        actor = Actor.for_user(current_principal().user, request_info())
        clinic = use_cases.change_clinic_timezone().execute(actor, clinic_id, body.timezone)
        return jsonify({"id": str(clinic.id), "timezone": clinic.timezone})

    return bp

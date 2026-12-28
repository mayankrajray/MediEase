"""Ops connect a clinic's own WhatsApp number (M8-P1; FR-BIL-WA-01; Q1, Q-P1-1..8).

| Endpoint | Access |
|---|---|
| ``GET /api/v1/ops/clinics/{clinic_id}/whatsapp`` | ``@ops``: the open connection, or null |
| ``PUT /api/v1/ops/clinics/{clinic_id}/whatsapp`` | ``@ops``: Meta's check, then connect; audited |
| ``DELETE /api/v1/ops/clinics/{clinic_id}/whatsapp`` | ``@ops``: stop using it; audited |

The access token and the app secret go in once and never come back: no response, log or audit
entry carries them.
"""

from __future__ import annotations

from typing import Any, Protocol
from uuid import UUID

from flask import Blueprint, Response, jsonify
from pydantic import BaseModel, ConfigDict, Field

from mediease_api.application.context import Actor
from mediease_api.application.messaging.connections import (
    ConnectInput,
    ConnectWhatsApp,
    DisconnectWhatsApp,
    GetWhatsAppConnection,
)
from mediease_api.delivery.http.access import current_principal, ops
from mediease_api.delivery.http.request_info import request_info
from mediease_api.delivery.http.validation import parse_json
from mediease_api.domain.messaging.connection import WhatsAppConnection


class WhatsAppConnectionUseCases(Protocol):
    def get_whatsapp_connection(self) -> GetWhatsAppConnection: ...
    def connect_whatsapp(self) -> ConnectWhatsApp: ...
    def disconnect_whatsapp(self) -> DisconnectWhatsApp: ...


class ConnectIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    phone_number_id: str = Field(min_length=1, max_length=30)
    waba_id: str = Field(min_length=1, max_length=30)
    access_token: str = Field(min_length=1, max_length=2000, repr=False)
    app_secret: str = Field(min_length=1, max_length=200, repr=False)
    templates_approved: bool


def _iso(value: Any) -> str | None:
    return value.isoformat() if value is not None else None


def connection_body(connection: WhatsAppConnection | None) -> dict[str, Any] | None:
    if connection is None:
        return None
    return {
        "id": str(connection.id),
        "status": connection.status.value,
        "phone_number_id": connection.phone_number_id,
        "waba_id": connection.waba_id,
        "display_phone": connection.display_phone,
        "verified_name": connection.verified_name,
        "quality_rating": connection.quality_rating,
        "connected_at": connection.connected_at.isoformat(),
        "error_code": connection.error_code,
        "error_at": _iso(connection.error_at),
    }


def create_whatsapp_connections_blueprint(use_cases: WhatsAppConnectionUseCases) -> Blueprint:
    bp = Blueprint("whatsapp_connections", __name__, url_prefix="/api/v1")

    @bp.after_request
    def _no_store(response: Response) -> Response:
        response.headers["Cache-Control"] = "no-store"
        return response

    def _actor() -> Actor:
        return Actor.for_user(current_principal().user, request_info())

    @bp.get("/ops/clinics/<uuid:clinic_id>/whatsapp")
    @ops
    def get_whatsapp_connection(clinic_id: UUID) -> Response:
        connection = use_cases.get_whatsapp_connection().execute(clinic_id)
        return jsonify({"connection": connection_body(connection)})

    @bp.put("/ops/clinics/<uuid:clinic_id>/whatsapp")
    @ops
    def connect_whatsapp(clinic_id: UUID) -> Response:
        body = parse_json(ConnectIn)
        connection = use_cases.connect_whatsapp().execute(
            _actor(),
            clinic_id,
            ConnectInput(
                phone_number_id=body.phone_number_id,
                waba_id=body.waba_id,
                access_token=body.access_token,
                app_secret=body.app_secret,
                templates_approved=body.templates_approved,
            ),
        )
        return jsonify({"connection": connection_body(connection)})

    @bp.delete("/ops/clinics/<uuid:clinic_id>/whatsapp")
    @ops
    def disconnect_whatsapp(clinic_id: UUID) -> tuple[str, int]:
        use_cases.disconnect_whatsapp().execute(_actor(), clinic_id)
        return "", 204

    return bp

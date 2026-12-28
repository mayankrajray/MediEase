"""A clinic's own WhatsApp number (M8-P1; FR-BIL-WA-01; M8 Q1, Q-P1-1..8).

Ops enter a clinic's WhatsApp Cloud API phone number ID, its business account ID, an access token
and the app secret of the clinic's Meta app, once Meta has confirmed the number and token. The
clinic's messages then go out from its own number. A clinic without a connection uses the
platform's ``WHATSAPP_*`` settings, as before M8.

``ACTIVE`` → ``ERROR`` when Meta refuses the token (Q-P1-4): the clinic's messages then fail with
``MSG_CONNECTION_ERROR`` and never fall back to the platform's number. Any open connection →
``DISCONNECTED`` when ops disconnect or replace it; a disconnected row is kept as history and its
number may be connected again, to this clinic or another. The token and the app secret are held
encrypted by the caller; this object only carries the ciphertexts.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from uuid import UUID

from mediease_api.domain.shared.errors import DomainError, InvalidValue
from mediease_api.domain.shared.time import require_utc

# Meta's IDs are long decimal numbers.
_META_ID = re.compile(r"^[0-9]{5,30}$")
TOKEN_MAX = 2000
SECRET_MIN, SECRET_MAX = 16, 200
TEXT_MAX = 200


class ConnectionStatus(StrEnum):
    ACTIVE = "ACTIVE"
    ERROR = "ERROR"
    DISCONNECTED = "DISCONNECTED"


# The states a clinic sends through; one at a time per clinic.
OPEN_STATUSES = frozenset({ConnectionStatus.ACTIVE, ConnectionStatus.ERROR})


class ConnectionCheckFailed(DomainError):
    """Meta did not confirm the number and token; nothing was saved. ``reason`` says why."""

    code = "MSG_CONNECTION_CHECK_FAILED"

    def __init__(self, reason: str) -> None:
        super().__init__(f"Meta did not accept these details: {reason}.")
        self.reason = reason


class TemplatesNotConfirmed(DomainError):
    """Q-P1-3: ops confirm the clinic's account has MediEase's templates approved."""

    code = "MSG_TEMPLATES_NOT_CONFIRMED"

    def __init__(self) -> None:
        super().__init__("Confirm that MediEase's message templates are approved for this account.")


class NoConnection(DomainError):
    """The clinic has no WhatsApp connection to disconnect."""

    code = "MSG_NO_CONNECTION"

    def __init__(self) -> None:
        super().__init__("This clinic has no WhatsApp connection.")


def meta_id(field: str, value: str) -> str:
    value = value.strip()
    if not _META_ID.fullmatch(value):
        raise InvalidValue(field, "must be the number Meta shows (5-30 digits)")
    return value


def credential(field: str, value: str, *, low: int, high: int) -> str:
    value = value.strip()
    if not low <= len(value) <= high or any(c.isspace() for c in value):
        raise InvalidValue(field, f"must be {low}-{high} characters without spaces")
    return value


@dataclass(frozen=True, slots=True)
class AccountInfo:
    """What Meta says about the number when the token is checked."""

    display_phone: str
    verified_name: str
    quality_rating: str


@dataclass(slots=True)
class WhatsAppConnection:
    id: UUID
    clinic_id: UUID
    status: ConnectionStatus
    phone_number_id: str
    waba_id: str
    display_phone: str
    verified_name: str
    quality_rating: str
    token_encrypted: str
    app_secret_encrypted: str
    connected_by: UUID
    connected_at: datetime
    created_at: datetime
    updated_at: datetime
    error_code: str | None = None
    error_at: datetime | None = None
    disconnected_by: UUID | None = None
    disconnected_at: datetime | None = None

    @classmethod
    def connect(
        cls,
        *,
        id: UUID,
        clinic_id: UUID,
        phone_number_id: str,
        waba_id: str,
        info: AccountInfo,
        token_encrypted: str,
        app_secret_encrypted: str,
        by: UUID,
        now: datetime,
    ) -> WhatsAppConnection:
        now = require_utc(now, "now")
        return cls(
            id=id,
            clinic_id=clinic_id,
            status=ConnectionStatus.ACTIVE,
            phone_number_id=meta_id("phone_number_id", phone_number_id),
            waba_id=meta_id("waba_id", waba_id),
            display_phone=info.display_phone.strip()[:TEXT_MAX] or "unknown",
            verified_name=info.verified_name.strip()[:TEXT_MAX] or "unknown",
            quality_rating=info.quality_rating.strip()[:TEXT_MAX] or "UNKNOWN",
            token_encrypted=token_encrypted,
            app_secret_encrypted=app_secret_encrypted,
            connected_by=by,
            connected_at=now,
            created_at=now,
            updated_at=now,
        )

    @property
    def is_open(self) -> bool:
        return self.status in OPEN_STATUSES

    def mark_error(self, code: str, now: datetime) -> bool:
        """Q-P1-4: Meta refused the token. True if this changed the status."""
        if self.status is not ConnectionStatus.ACTIVE:
            return False
        now = require_utc(now, "now")
        self.status = ConnectionStatus.ERROR
        self.error_code = code
        self.error_at = now
        self.updated_at = now
        return True

    def disconnect(self, *, by: UUID, now: datetime) -> None:
        if not self.is_open:
            raise NoConnection()
        now = require_utc(now, "now")
        self.status = ConnectionStatus.DISCONNECTED
        self.disconnected_by = by
        self.disconnected_at = now
        self.updated_at = now

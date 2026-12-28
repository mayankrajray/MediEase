"""A clinic's own WhatsApp number (M8-P1): its connection, Meta's check and the send adapter."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

from mediease_api.domain.messaging.connection import AccountInfo, WhatsAppConnection
from mediease_api.ports.messaging import MessagingPort


class WhatsAppConnectionRepository(Protocol):
    """One clinic's WhatsApp connections (tenant-scoped); at most one open at a time."""

    def add(self, connection: WhatsAppConnection) -> None: ...

    def update(self, connection: WhatsAppConnection) -> None: ...

    def current(self, *, for_update: bool = False) -> WhatsAppConnection | None:
        """The open connection (active or in error), if any."""
        ...

    def get(self, connection_id: UUID) -> WhatsAppConnection | None: ...


@dataclass(frozen=True, slots=True)
class ConnectionSecret:
    clinic_id: UUID
    connection_id: UUID
    app_secret_encrypted: str


class WhatsAppConnectionLookup(Protocol):
    """Reviewed cross-clinic read (M8-P1, Q-P1-2): a webhook names a phone number ID before we
    know its clinic. Returns the open connections' encrypted app secrets for those numbers, to
    check the signature with; nothing else."""

    def secrets_for(self, phone_number_ids: Sequence[str]) -> Sequence[ConnectionSecret]: ...

    def number_in_use(self, phone_number_id: str) -> UUID | None:
        """The clinic whose open connection already uses this number, if any."""
        ...


class SecretCipher(Protocol):
    """Encryption at rest for a connection's token and app secret (``WHATSAPP_TOKEN_KEYS``)."""

    def encrypt(self, value: str) -> str: ...

    def decrypt(self, token: str) -> str: ...


class WhatsAppAccountCheck(Protocol):
    def check(self, phone_number_id: str, access_token: str) -> AccountInfo:
        """Ask Meta about the number with the token; ``ConnectionCheckFailed`` if it says no."""
        ...


class ClinicMessagingFactory(Protocol):
    def for_connection(self, phone_number_id: str, access_token: str) -> MessagingPort:
        """The send adapter for one clinic's own number."""
        ...

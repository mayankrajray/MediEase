"""Ops connect a clinic's own WhatsApp number (M8-P1; FR-BIL-WA-01; M8 Q1, Q-P1-1..8).

*Connect* checks the phone number ID and token with Meta first (outside the transaction, so no
lock is held over the call), then stores the connection with the token and app secret encrypted,
replacing any open one, and audits ``whatsapp.connected`` with the number's ID only. *Disconnect*
stops using it (``whatsapp.disconnected``); the clinic's messages then go out as before M8.
Neither ever returns or logs a secret.

``ClinicConnections`` is what the sender asks for each message: the clinic's open connection and
the adapter for it, or nothing (the platform's number).
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import structlog

from mediease_api.application.audit import record_event
from mediease_api.application.context import Actor
from mediease_api.domain.audit.actions import AuditAction
from mediease_api.domain.messaging.connection import (
    SECRET_MAX,
    SECRET_MIN,
    TOKEN_MAX,
    ConnectionStatus,
    NoConnection,
    TemplatesNotConfirmed,
    WhatsAppConnection,
    credential,
    meta_id,
)
from mediease_api.domain.messaging.errors import MSG_CONNECTION_ERROR, ProviderRefused
from mediease_api.domain.messaging.message import Channel
from mediease_api.domain.shared.errors import DomainError, NotFound
from mediease_api.ports.clock import ClockPort
from mediease_api.ports.ids import IdPort
from mediease_api.ports.messaging import (
    MessagingPort,
    OutboundTemplateMessage,
    ProviderAccepted,
    WebhookVerifier,
)
from mediease_api.ports.unit_of_work import TenantRepositories, UnitOfWork
from mediease_api.ports.whatsapp import ClinicMessagingFactory, SecretCipher, WhatsAppAccountCheck

logger = structlog.get_logger(__name__)

ENTITY = "whatsapp_connection"


class NumberInUse(DomainError):
    """Another clinic's open connection already uses this phone number."""

    code = "MSG_NUMBER_IN_USE"

    def __init__(self) -> None:
        super().__init__("Another clinic is already connected to this WhatsApp number.")


@dataclass(frozen=True, slots=True)
class ConnectInput:
    phone_number_id: str
    waba_id: str
    access_token: str
    app_secret: str
    templates_approved: bool


class GetWhatsAppConnection:
    def __init__(self, *, uow: UnitOfWork) -> None:
        self._uow = uow

    def execute(self, clinic_id: UUID) -> WhatsAppConnection | None:
        with self._uow as uow:
            if uow.clinics.get(clinic_id) is None:
                raise NotFound("clinic")
            return uow.tenant(clinic_id).whatsapp_connections.current()


class ConnectWhatsApp:
    def __init__(
        self,
        *,
        uow: UnitOfWork,
        clock: ClockPort,
        ids: IdPort,
        check: WhatsAppAccountCheck,
        cipher: SecretCipher,
    ) -> None:
        self._uow = uow
        self._clock = clock
        self._ids = ids
        self._check = check
        self._cipher = cipher

    def execute(self, actor: Actor, clinic_id: UUID, data: ConnectInput) -> WhatsAppConnection:
        phone_number_id = meta_id("phone_number_id", data.phone_number_id)
        waba_id = meta_id("waba_id", data.waba_id)
        token = credential("access_token", data.access_token, low=20, high=TOKEN_MAX)
        secret = credential("app_secret", data.app_secret, low=SECRET_MIN, high=SECRET_MAX)
        if not data.templates_approved:
            raise TemplatesNotConfirmed()
        with self._uow as uow:
            if uow.clinics.get(clinic_id) is None:
                raise NotFound("clinic")
            self._check_number(uow, clinic_id, phone_number_id)
        info = self._check.check(phone_number_id, token)
        with self._uow as uow:
            # The clinic row serialises two connects for the same clinic.
            if uow.clinics.get(clinic_id, for_update=True) is None:  # pragma: no cover - checked
                raise NotFound("clinic")
            self._check_number(uow, clinic_id, phone_number_id)
            now = self._clock.now()
            tenant = uow.tenant(clinic_id)
            current = tenant.whatsapp_connections.current(for_update=True)
            if current is not None:
                current.disconnect(by=actor.user_id, now=now)
                tenant.whatsapp_connections.update(current)
            connection = WhatsAppConnection.connect(
                id=self._ids.new_id(),
                clinic_id=clinic_id,
                phone_number_id=phone_number_id,
                waba_id=waba_id,
                info=info,
                token_encrypted=self._cipher.encrypt(token),
                app_secret_encrypted=self._cipher.encrypt(secret),
                by=actor.user_id,
                now=now,
            )
            tenant.whatsapp_connections.add(connection)
            _audit(
                uow,
                self._ids,
                AuditAction.WHATSAPP_CONNECTED,
                actor,
                connection,
                now,
                replaced=current is not None,
            )
            uow.commit()
        logger.info(
            "whatsapp.connected",
            clinic_id=str(clinic_id),
            connection_id=str(connection.id),
            replaced=current is not None,
        )
        return connection

    @staticmethod
    def _check_number(uow: UnitOfWork, clinic_id: UUID, phone_number_id: str) -> None:
        owner = uow.whatsapp_connection_lookup.number_in_use(phone_number_id)
        if owner is not None and owner != clinic_id:
            raise NumberInUse()


class DisconnectWhatsApp:
    def __init__(self, *, uow: UnitOfWork, clock: ClockPort, ids: IdPort) -> None:
        self._uow = uow
        self._clock = clock
        self._ids = ids

    def execute(self, actor: Actor, clinic_id: UUID) -> None:
        with self._uow as uow:
            if uow.clinics.get(clinic_id, for_update=True) is None:
                raise NotFound("clinic")
            tenant = uow.tenant(clinic_id)
            current = tenant.whatsapp_connections.current(for_update=True)
            if current is None:
                raise NoConnection()
            now = self._clock.now()
            current.disconnect(by=actor.user_id, now=now)
            tenant.whatsapp_connections.update(current)
            _audit(uow, self._ids, AuditAction.WHATSAPP_DISCONNECTED, actor, current, now)
            uow.commit()
        logger.info(
            "whatsapp.disconnected", clinic_id=str(clinic_id), connection_id=str(current.id)
        )


def _audit(
    uow: UnitOfWork,
    ids: IdPort,
    action: AuditAction,
    actor: Actor,
    connection: WhatsAppConnection,
    now: datetime,
    *,
    replaced: bool | None = None,
) -> None:
    # The number's ID only: never the token, the app secret or the display phone.
    metadata = {"phone_number_id": connection.phone_number_id}
    if replaced is not None:
        metadata["replaced"] = "true" if replaced else "false"
    record_event(
        uow,
        event_id=ids.new_id(),
        action=action,
        actor=actor,
        now=now,
        clinic_id=connection.clinic_id,
        entity_type=ENTITY,
        entity_id=connection.id,
        metadata=metadata,
    )


# --- the sender's side ------------------------------------------------------------------------


class _ConnectionInError:
    """Q-P1-4: a connection Meta refused sends nothing until ops replace it."""

    @property
    def channel(self) -> Channel:
        return Channel.WHATSAPP

    @property
    def provider(self) -> str:
        return "whatsapp_cloud"

    def send_template(self, msg: OutboundTemplateMessage) -> ProviderAccepted:
        raise ProviderRefused(MSG_CONNECTION_ERROR)


@dataclass(frozen=True, slots=True)
class Route:
    connection_id: UUID
    port: MessagingPort


class ClinicConnections:
    """Which number a clinic's WhatsApp message goes out from (M8-P1)."""

    def __init__(self, *, cipher: SecretCipher, factory: ClinicMessagingFactory) -> None:
        self._cipher = cipher
        self._factory = factory

    def route(self, tenant: TenantRepositories) -> Route | None:
        connection = tenant.whatsapp_connections.current()
        if connection is None:
            return None
        if connection.status is ConnectionStatus.ERROR:
            return Route(connection.id, _ConnectionInError())
        token = self._cipher.decrypt(connection.token_encrypted)
        return Route(connection.id, self._factory.for_connection(connection.phone_number_id, token))

    def refused(
        self, uow: UnitOfWork, clinic_id: UUID, connection_id: UUID, code: str, now: datetime
    ) -> None:
        """Q-P1-4: Meta refused the clinic's token; the connection is marked in error."""
        with uow:
            tenant = uow.tenant(clinic_id)
            connection = tenant.whatsapp_connections.current(for_update=True)
            if connection is None or connection.id != connection_id:
                return
            if connection.mark_error(code, now):
                tenant.whatsapp_connections.update(connection)
                uow.commit()
                logger.error(
                    "whatsapp.connection_error",
                    clinic_id=str(clinic_id),
                    connection_id=str(connection_id),
                    error_code=code,
                )


# --- the webhook's side (Q-P1-2) ----------------------------------------------------------------


def phone_number_ids(document: object) -> list[str]:
    """The phone number IDs a WhatsApp webhook body names (``entry[].changes[].value.metadata``)."""
    found: list[str] = []
    entries = document.get("entry") if isinstance(document, dict) else None
    for entry in entries if isinstance(entries, list) else []:
        changes = entry.get("changes") if isinstance(entry, dict) else None
        for change in changes if isinstance(changes, list) else []:
            value = change.get("value") if isinstance(change, dict) else None
            metadata = value.get("metadata") if isinstance(value, dict) else None
            number = metadata.get("phone_number_id") if isinstance(metadata, dict) else None
            if isinstance(number, str) and number not in found:
                found.append(number)
    return found[:10]


class ConnectionSignatures:
    """Q-P1-2: a webhook from a clinic's own Meta app is signed with that app's secret. The body
    names its phone number; the open connection for it gives the secret to check against. The
    names are read before the signature is proven, but only to choose which secret to try."""

    def __init__(
        self, *, cipher: SecretCipher, verifier_for: Callable[[str], WebhookVerifier]
    ) -> None:
        self._cipher = cipher
        self._verifier_for = verifier_for

    def verify(
        self, uow: UnitOfWork, document: object, body: bytes, signature: str | None
    ) -> UUID | None:
        """The clinic whose connection signed the body, or None."""
        numbers = phone_number_ids(document)
        if not numbers or not signature:
            return None
        with uow:
            secrets = uow.whatsapp_connection_lookup.secrets_for(numbers)
        for secret in secrets:
            app_secret = self._cipher.decrypt(secret.app_secret_encrypted)
            if self._verifier_for(app_secret).verify(body, signature):
                return secret.clinic_id
        return None

"""A clinic's own WhatsApp number on PostgreSQL (M8-P1; FR-BIL-WA-01; Q1, Q-P1-1..8).

Ops connect, replace and disconnect a clinic's number over HTTP (the console check stands in for
Meta, Q-P1-8); the token and app secret never come back. The clinic's messages then go out
through its number, even with the platform's messaging off; a refused token puts the connection
in error and its messages fail without falling back; usage from it is not billed by MediEase; a
webhook signed by the clinic's own app secret is accepted.
"""

from __future__ import annotations

import dataclasses
import hashlib
import hmac
import json
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

import pytest
from cryptography.fernet import Fernet
from flask.testing import FlaskClient
from pydantic import SecretStr
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.orm import Session, sessionmaker

from mediease_api.adapters.clock.system import SystemClock
from mediease_api.adapters.db.unit_of_work import SqlAlchemyUnitOfWork
from mediease_api.adapters.ids.uuid7 import Uuid7Generator
from mediease_api.adapters.messaging.catalog import YamlTemplateCatalog
from mediease_api.adapters.messaging.disabled import DisabledMessagingAdapter
from mediease_api.adapters.security.phone_cipher import FernetPhoneCipher
from mediease_api.adapters.security.text_cipher import FernetTextCipher
from mediease_api.application.invoicing.ledger import record_usage
from mediease_api.application.messaging.booking import SendBookingConfirmation
from mediease_api.application.messaging.connections import ClinicConnections
from mediease_api.application.messaging.sender import MessageSender
from mediease_api.bootstrap import create_app
from mediease_api.config.settings import AppEnv, AppSettings
from mediease_api.domain.jobs.retry import JobFailure
from mediease_api.domain.messaging.connection import AccountInfo, ConnectionCheckFailed
from mediease_api.domain.messaging.errors import (
    MSG_CONNECTION_ERROR,
    MSG_PROVIDER_AUTH,
    ProviderRefused,
)
from mediease_api.ports.messaging import MessagingPort
from tests.conftest import (
    _BLOBS,
    CHEAP_HASHER,
    TEST_IP_SALT,
    TEST_SIGNING_KEY,
    UowFactory,
    World,
    make_db_app,
)
from tests.integration.test_messaging_db import ScriptedProvider, _booked, _job, _messages, _raise
from tests.integration.test_visits_http import _code, _send
from tests.sessions_now import running_session

PHONE_ID = "106540352242922"
OTHER_PHONE_ID = "106540352249999"
WABA_ID = "102290129340398"
TOKEN = "EAAG-synthetic-clinic-token-0123456789"
APP_SECRET = "synthetic-clinic-app-secret-01"


def _url(clinic_id: UUID) -> str:
    return f"/api/v1/ops/clinics/{clinic_id}/whatsapp"


def _body(**changes: Any) -> dict[str, Any]:
    return {
        "phone_number_id": PHONE_ID,
        "waba_id": WABA_ID,
        "access_token": TOKEN,
        "app_secret": APP_SECRET,
        "templates_approved": True,
        **changes,
    }


def _rows(uow_factory: UowFactory, sql: str, **params: Any) -> list[Any]:
    with uow_factory() as uow:
        return list(uow._require_open().session.execute(text(sql), params))


def _cipher(database_url: str) -> FernetTextCipher:
    """The keys the test app encrypts with (conftest's environment)."""
    settings = AppSettings(
        APP_ENV=AppEnv.LOCAL,
        DATABASE_URL=database_url,
        JWT_SIGNING_KEY=SecretStr(TEST_SIGNING_KEY),
        AUDIT_IP_SALT=SecretStr(TEST_IP_SALT),
    )
    return FernetTextCipher(settings.whatsapp_token_keys())


@pytest.fixture
def db(migrated_database_url: str) -> Iterator[Engine]:
    engine = create_engine(migrated_database_url)
    yield engine
    engine.dispose()


def test_q1_ops_connect_replace_and_disconnect_a_clinics_number(
    world: World, uow_factory: UowFactory, migrated_database_url: str
) -> None:
    ops = world.client_for(world.ops)
    url = _url(world.a.clinic.id)
    assert ops.get(url).get_json() == {"connection": None}
    unconfirmed = _send(ops, "PUT", url, _body(templates_approved=False))
    assert (unconfirmed.status_code, _code(unconfirmed)) == (422, "MSG_TEMPLATES_NOT_CONFIRMED")
    assert _send(ops, "PUT", url, _body(phone_number_id="12ab")).status_code == 422
    assert _send(ops, "PUT", url, _body(access_token="short")).status_code == 422

    done = _send(ops, "PUT", url, _body())
    assert done.status_code == 200, done.get_json()
    connection = done.get_json()["connection"]
    assert (connection["status"], connection["phone_number_id"], connection["waba_id"]) == (
        "ACTIVE",
        PHONE_ID,
        WABA_ID,
    )
    assert connection["display_phone"] == "Test number …2922"  # the console check (Q-P1-8)
    # The secrets go in once and never come back, and are stored as ciphertext.
    for response in (done, ops.get(url)):
        assert TOKEN not in response.get_data(as_text=True)
        assert APP_SECRET not in response.get_data(as_text=True)
    [row] = _rows(
        uow_factory, "SELECT token_encrypted, app_secret_encrypted FROM whatsapp_connections"
    )
    assert TOKEN not in row.token_encrypted and APP_SECRET not in row.app_secret_encrypted
    cipher = _cipher(migrated_database_url)
    assert cipher.decrypt(row.token_encrypted) == TOKEN
    assert cipher.decrypt(row.app_secret_encrypted) == APP_SECRET

    # Clinic staff never reach it; another clinic cannot take an open number.
    owner = world.client_for(world.a.owner)
    assert owner.get(url).status_code == 403
    taken = _send(ops, "PUT", _url(world.b.clinic.id), _body())
    assert (taken.status_code, _code(taken)) == (409, "MSG_NUMBER_IN_USE")
    assert ops.get(_url(UUID(int=1))).status_code == 404

    replaced = _send(ops, "PUT", url, _body(phone_number_id=OTHER_PHONE_ID))
    assert replaced.status_code == 200, replaced.get_json()
    assert replaced.get_json()["connection"]["phone_number_id"] == OTHER_PHONE_ID
    states = _rows(
        uow_factory, "SELECT phone_number_id, status FROM whatsapp_connections ORDER BY created_at"
    )
    assert [(r.phone_number_id, r.status) for r in states] == [
        (PHONE_ID, "DISCONNECTED"),
        (OTHER_PHONE_ID, "ACTIVE"),
    ]
    # The first number is free again: clinic B may connect it.
    assert _send(ops, "PUT", _url(world.b.clinic.id), _body()).status_code == 200

    assert _send(ops, "DELETE", url).status_code == 204
    assert ops.get(url).get_json() == {"connection": None}
    again = _send(ops, "DELETE", url)
    assert (again.status_code, _code(again)) == (409, "MSG_NO_CONNECTION")

    audits = _rows(
        uow_factory,
        "SELECT action, metadata FROM audit_events WHERE entity_type = 'whatsapp_connection'"
        " AND clinic_id = :c ORDER BY occurred_at, id",
        c=world.a.clinic.id,
    )
    assert [(a.action, a.metadata) for a in audits] == [
        ("whatsapp.connected", {"phone_number_id": PHONE_ID, "replaced": "false"}),
        ("whatsapp.connected", {"phone_number_id": OTHER_PHONE_ID, "replaced": "true"}),
        ("whatsapp.disconnected", {"phone_number_id": OTHER_PHONE_ID}),
    ]


@dataclass
class RefusingCheck:
    reason: str = "the access token was refused"
    calls: list[str] = field(default_factory=list)

    def check(self, phone_number_id: str, access_token: str) -> AccountInfo:
        self.calls.append(phone_number_id)
        raise ConnectionCheckFailed(self.reason)


def test_q1_a_number_meta_does_not_confirm_is_not_saved(
    world: World, migrated_database_url: str, uow_factory: UowFactory
) -> None:
    check = RefusingCheck()
    refusing = dataclasses.replace(
        world, app=make_db_app(migrated_database_url, whatsapp_check=check)
    )
    ops = refusing.client_for(world.ops)
    refused = _send(ops, "PUT", _url(world.a.clinic.id), _body())
    assert (refused.status_code, _code(refused)) == (422, "MSG_CONNECTION_CHECK_FAILED")
    assert "the access token was refused" in refused.get_json()["error"]["message"]
    assert check.calls == [PHONE_ID]
    assert _rows(uow_factory, "SELECT id FROM whatsapp_connections") == []


@dataclass
class Factory:
    provider: ScriptedProvider
    calls: list[tuple[str, str]] = field(default_factory=list)

    def for_connection(self, phone_number_id: str, access_token: str) -> MessagingPort:
        self.calls.append((phone_number_id, access_token))
        return self.provider


def _booking_sender(
    session_factory: sessionmaker[Session], factory: Factory, database_url: str
) -> SendBookingConfirmation:
    sender = MessageSender(
        uow=SqlAlchemyUnitOfWork(session_factory),
        clock=SystemClock(),
        ids=Uuid7Generator(),
        # Q-P1-5: the platform's messaging is off; the clinic's own number still sends.
        messaging=DisabledMessagingAdapter(),
        templates=YamlTemplateCatalog.from_package(),
        phones=FernetPhoneCipher([Fernet.generate_key()]),
        connections=ClinicConnections(cipher=_cipher(database_url), factory=factory),
    )
    return SendBookingConfirmation(sender=sender)


def test_q_p1_1_4_5_messages_go_out_from_the_clinics_number_and_stop_when_meta_refuses(
    world: World,
    db: Engine,
    session_factory: sessionmaker[Session],
    uow_factory: UowFactory,
    migrated_database_url: str,
) -> None:
    ops = world.client_for(world.ops)
    connected = _send(ops, "PUT", _url(world.a.clinic.id), _body())
    connection_id = connected.get_json()["connection"]["id"]
    factory = Factory(ScriptedProvider())
    send = _booking_sender(session_factory, factory, migrated_database_url)
    session = running_session(world.client_for(world.a.owner), world.a.doctor.id)

    _, first = _booked(world, session=session)
    send(_job(db, f"booking_confirmed:{first}"))
    assert factory.calls == [(PHONE_ID, TOKEN)]
    [row] = _messages(db, f"booking_confirmed:{first}")
    assert (row.status, str(row.connection_id)) == ("SENT", connection_id)

    # Q-P1-1: Meta bills the clinic for its own number, so MediEase's ledger records nothing.
    with uow_factory() as uow:
        tenant = uow.tenant(world.a.clinic.id)
        message = tenant.messages.get(row.id)
        assert message is not None
        message.cost_millipaise = 78_000
        assert not record_usage(
            uow, tenant, message, units=1, ids=Uuid7Generator(), now=message.updated_at
        )

    # Q-P1-4: Meta refuses the token; the connection is in error and the message failed.
    factory.provider.script.append(_raise(ProviderRefused(MSG_PROVIDER_AUTH)))
    _, second = _booked(world, session=session)
    with pytest.raises(JobFailure):
        send(_job(db, f"booking_confirmed:{second}"))
    [failed] = _messages(db, f"booking_confirmed:{second}")
    assert (failed.status, failed.error_code) == ("FAILED", MSG_PROVIDER_AUTH)
    state = ops.get(_url(world.a.clinic.id)).get_json()["connection"]
    assert (state["status"], state["error_code"]) == ("ERROR", MSG_PROVIDER_AUTH)

    # Then nothing is sent, and never from the platform's number instead.
    _, third = _booked(world, session=session)
    with pytest.raises(JobFailure):
        send(_job(db, f"booking_confirmed:{third}"))
    [blocked] = _messages(db, f"booking_confirmed:{third}")
    assert (blocked.status, blocked.error_code) == ("FAILED", MSG_CONNECTION_ERROR)
    assert len(factory.provider.calls) == 2

    # Replacing the connection sends again.
    _send(ops, "PUT", _url(world.a.clinic.id), _body())
    _, fourth = _booked(world, session=session)
    send(_job(db, f"booking_confirmed:{fourth}"))
    [sent] = _messages(db, f"booking_confirmed:{fourth}")
    assert sent.status == "SENT"


def test_q_p1_1_a_clinic_without_a_connection_sends_as_before(
    world: World, db: Engine, session_factory: sessionmaker[Session], migrated_database_url: str
) -> None:
    factory = Factory(ScriptedProvider())
    _, appointment = _booked(world)
    send = _booking_sender(session_factory, factory, migrated_database_url)
    send(_job(db, f"booking_confirmed:{appointment}"))
    assert factory.calls == []
    [row] = _messages(db, f"booking_confirmed:{appointment}")
    # The platform's messaging is off here: not sent, from no connection.
    assert (row.status, row.error_code, row.connection_id) == (
        "FAILED",
        "MSG_CHANNEL_DISABLED",
        None,
    )


# --- Q-P1-2: delivery reports signed by the clinic's own app -----------------------------------


@pytest.fixture
def hooks(migrated_database_url: str, world: World) -> Iterator[FlaskClient]:
    settings = AppSettings(
        APP_ENV=AppEnv.LOCAL,
        DATABASE_URL=migrated_database_url,
        JWT_SIGNING_KEY=SecretStr(TEST_SIGNING_KEY),
        AUDIT_IP_SALT=SecretStr(TEST_IP_SALT),
        BLOB_LOCAL_DIR=_BLOBS.name,
        WHATSAPP_APP_SECRET=SecretStr("synthetic-platform-app-secret"),
        WHATSAPP_VERIFY_TOKEN=SecretStr("synthetic-verify-token-01"),
    )
    with create_app(settings, password_hasher=CHEAP_HASHER).test_client() as client:
        yield client


def _post(client: FlaskClient, document: dict[str, Any], secret: str) -> int:
    body = json.dumps(document).encode()
    signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    resp = client.post(
        "/webhooks/whatsapp",
        data=body,
        headers={"X-Hub-Signature-256": signature, "Content-Type": "application/json"},
    )
    return resp.status_code


def _webhook(phone_number_id: str) -> dict[str, Any]:
    value = {
        "messaging_product": "whatsapp",
        "metadata": {"display_phone_number": "15550001111", "phone_number_id": phone_number_id},
        "statuses": [{"id": "wamid.SYNTHETIC", "status": "delivered", "timestamp": "1"}],
    }
    return {
        "object": "whatsapp_business_account",
        "entry": [{"id": WABA_ID, "changes": [{"field": "messages", "value": value}]}],
    }


def test_q_p1_2_a_webhook_signed_by_the_clinics_app_is_accepted(
    world: World, hooks: FlaskClient
) -> None:
    ops = world.client_for(world.ops)
    _send(ops, "PUT", _url(world.a.clinic.id), _body())
    assert _post(hooks, _webhook(PHONE_ID), APP_SECRET) == 200
    assert _post(hooks, _webhook(PHONE_ID), "synthetic-platform-app-secret") == 200
    # The clinic's secret proves only its own number; a wrong secret proves nothing.
    assert _post(hooks, _webhook(OTHER_PHONE_ID), APP_SECRET) == 401
    assert _post(hooks, _webhook(PHONE_ID), "not-the-secret-of-anyone") == 401
    # A disconnected number's secret no longer works.
    _send(ops, "DELETE", _url(world.a.clinic.id))
    second = _webhook(PHONE_ID)
    second["entry"][0]["changes"][0]["value"]["statuses"][0]["id"] = "wamid.SYNTHETIC-2"
    assert _post(hooks, second, APP_SECRET) == 401

"""A clinic's own WhatsApp number (M8-P1; Q1, Q-P1-4)."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from mediease_api.domain.messaging.connection import (
    AccountInfo,
    ConnectionStatus,
    NoConnection,
    WhatsAppConnection,
    credential,
    meta_id,
)
from mediease_api.domain.shared.errors import InvalidValue
from tests.builders import new_id

NOW = datetime(2026, 12, 28, 6, 0, tzinfo=UTC)
LATER = datetime(2026, 12, 29, 6, 0, tzinfo=UTC)


def _connection() -> WhatsAppConnection:
    return WhatsAppConnection.connect(
        id=new_id(),
        clinic_id=new_id(),
        phone_number_id=" 106540352242922 ",
        waba_id="102290129340398",
        info=AccountInfo("+91 90000 00001", "Sample Clinic", "GREEN"),
        token_encrypted="ciphertext-token",
        app_secret_encrypted="ciphertext-secret",
        by=new_id(),
        now=NOW,
    )


def test_q1_meta_ids_are_digits_and_credentials_have_no_spaces() -> None:
    assert meta_id("phone_number_id", " 12345 ") == "12345"
    for bad in ("1234", "12ab5", "1" * 31, ""):
        with pytest.raises(InvalidValue):
            meta_id("phone_number_id", bad)
    assert credential("app_secret", " abcdefghijklmnop ", low=16, high=200) == "abcdefghijklmnop"
    for bad in ("short", "has a space inside it", "x" * 201):
        with pytest.raises(InvalidValue):
            credential("app_secret", bad, low=16, high=200)


def test_q1_a_new_connection_is_active_with_what_meta_said() -> None:
    connection = _connection()
    assert connection.status is ConnectionStatus.ACTIVE and connection.is_open
    assert connection.phone_number_id == "106540352242922"
    assert (connection.display_phone, connection.verified_name, connection.quality_rating) == (
        "+91 90000 00001",
        "Sample Clinic",
        "GREEN",
    )


def test_q_p1_4_a_refused_token_puts_it_in_error_once_and_disconnect_closes_it() -> None:
    connection = _connection()
    assert connection.mark_error("MSG_PROVIDER_AUTH", LATER)
    assert (connection.status, connection.error_code, connection.error_at) == (
        ConnectionStatus.ERROR,
        "MSG_PROVIDER_AUTH",
        LATER,
    )
    assert not connection.mark_error("MSG_PROVIDER_AUTH", LATER)
    assert connection.is_open  # still the clinic's until ops replace it
    by = new_id()
    connection.disconnect(by=by, now=LATER)
    assert (connection.status, connection.disconnected_by) == (ConnectionStatus.DISCONNECTED, by)
    assert not connection.is_open
    with pytest.raises(NoConnection):
        connection.disconnect(by=by, now=LATER)

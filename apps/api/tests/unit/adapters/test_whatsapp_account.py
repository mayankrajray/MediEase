"""Meta's check of a clinic's own number (M8-P1; Q1, Q-P1-2, Q-P1-8)."""

from __future__ import annotations

import json
from collections.abc import Mapping

import pytest

from mediease_api.adapters.messaging.whatsapp_account import (
    ConsoleAccountCheck,
    GraphAccountCheck,
)
from mediease_api.adapters.messaging.whatsapp_cloud import HttpResult
from mediease_api.application.messaging.connections import phone_number_ids
from mediease_api.domain.messaging.connection import ConnectionCheckFailed

TOKEN = "EAAG-synthetic-clinic-token-0123456789"


class FakeGet:
    def __init__(self, result: HttpResult | Exception) -> None:
        self.result = result
        self.calls: list[tuple[str, Mapping[str, str]]] = []

    def __call__(self, url: str, headers: Mapping[str, str], timeout: float) -> HttpResult:
        self.calls.append((url, headers))
        if isinstance(self.result, Exception):
            raise self.result
        return self.result


def _check(result: HttpResult | Exception) -> tuple[GraphAccountCheck, FakeGet]:
    get = FakeGet(result)
    return GraphAccountCheck(api_version="v26.0", graph_url="https://graph.example", get=get), get


def test_q1_the_check_asks_graph_about_the_number_with_the_token() -> None:
    body = {
        "display_phone_number": "+91 90000 00001",
        "verified_name": "Sample",
        "quality_rating": "GREEN",
    }
    check, get = _check(HttpResult(200, json.dumps(body).encode()))
    info = check.check("106540352242922", TOKEN)
    assert (info.display_phone, info.verified_name, info.quality_rating) == (
        "+91 90000 00001",
        "Sample",
        "GREEN",
    )
    [(url, headers)] = get.calls
    assert url.startswith("https://graph.example/v26.0/106540352242922?fields=")
    assert headers == {"Authorization": f"Bearer {TOKEN}"}


@pytest.mark.parametrize(
    ("result", "reason"),
    [
        (HttpResult(401, b'{"error":{"code":190}}'), "the access token was refused"),
        (HttpResult(400, b'{"error":{"code":190}}'), "the access token was refused"),
        (HttpResult(400, b'{"error":{"code":100}}'), "this token cannot see that phone number ID"),
        (HttpResult(403, b'{"error":{"code":200}}'), "Meta refused the request (code 200)"),
        (HttpResult(500, b"not json"), "Meta refused the request (code 500)"),
        (TimeoutError(), "Meta could not be reached; try again"),
        (OSError("reset"), "Meta could not be reached; try again"),
    ],
)
def test_q1_a_refusal_says_why_without_the_token(
    result: HttpResult | Exception, reason: str
) -> None:
    check, _ = _check(result)
    with pytest.raises(ConnectionCheckFailed) as caught:
        check.check("106540352242922", TOKEN)
    assert caught.value.reason == reason
    assert TOKEN not in str(caught.value)


def test_q_p1_8_the_console_checks_nothing_and_says_so() -> None:
    info = ConsoleAccountCheck().check("106540352242922", TOKEN)
    assert info.display_phone == "Test number …2922"
    assert "Not checked with Meta" in info.verified_name


def test_q_p1_2_a_webhook_names_its_numbers() -> None:
    document = {
        "entry": [
            {"changes": [{"value": {"metadata": {"phone_number_id": "111111"}}}]},
            {
                "changes": [
                    {"value": {"metadata": {"phone_number_id": "222222"}}},
                    {"value": {"metadata": {"phone_number_id": "111111"}}},
                    {"value": "odd"},
                ]
            },
        ]
    }
    assert phone_number_ids(document) == ["111111", "222222"]
    assert phone_number_ids(None) == [] and phone_number_ids({"entry": "x"}) == []

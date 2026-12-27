"""MediEase's details on its invoices (M8-P6, Q-P6-1): settings, not secrets."""

from __future__ import annotations

from typing import Any

import pytest
from pydantic import SecretStr, ValidationError

from mediease_api.config.settings import AppSettings
from mediease_api.delivery.cli import config_check


def _settings(**values: Any) -> AppSettings:
    base: dict[str, Any] = {
        "DATABASE_URL": "postgresql+psycopg://u:p@localhost/db",
        "JWT_SIGNING_KEY": SecretStr("x" * 40),
        "AUDIT_IP_SALT": SecretStr("y" * 40),
    }
    base.update(values)
    return AppSettings(**base)


def test_q_p6_1_the_invoice_details_default_to_the_name_only() -> None:
    s = _settings()
    assert (s.INVOICE_SELLER_NAME, s.INVOICE_SELLER_ADDRESS) == ("MediEase", "")
    assert (s.INVOICE_SELLER_EMAIL, s.INVOICE_UPI_ID) == ("", "")


def test_q_p6_1_the_invoice_details_are_checked_and_tidied() -> None:
    s = _settings(
        INVOICE_SELLER_ADDRESS="  1 Sample Road,\n Sample City  ",
        INVOICE_SELLER_EMAIL=" billing@mediease.example ",
        INVOICE_UPI_ID=" mediease.sample@upi ",
    )
    assert s.INVOICE_SELLER_ADDRESS == "1 Sample Road, Sample City"
    assert (s.INVOICE_SELLER_EMAIL, s.INVOICE_UPI_ID) == (
        "billing@mediease.example",
        "mediease.sample@upi",
    )
    for field, bad in (
        ("INVOICE_UPI_ID", "not-a-upi-id"),
        ("INVOICE_UPI_ID", "a@b@c"),
        ("INVOICE_SELLER_EMAIL", "two@a.example, more@b.example"),
        ("INVOICE_SELLER_NAME", "<b>MediEase</b>"),
        ("INVOICE_SELLER_NAME", ""),
    ):
        with pytest.raises(ValidationError):
            _settings(**{field: bad})


def test_q_p6_1_config_check_lists_them() -> None:
    lines = config_check.describe(_settings(INVOICE_UPI_ID="mediease.sample@upi"))
    invoices = {name: value for group, name, value in lines if group == "invoices"}
    assert invoices == {
        "INVOICE_SELLER_NAME": "MediEase",
        "INVOICE_SELLER_ADDRESS": "NOT SET",
        "INVOICE_SELLER_EMAIL": "NOT SET",
        "INVOICE_UPI_ID": "mediease.sample@upi",
    }

"""``make seed``'s patient portal history on PostgreSQL (M10-P4, issue #106).

The seed imports one invented clinic with a patient, five past visits (prescribed and billed:
Cash, UPI, Cash + UPI, Card, and one still due), a follow-up and an upcoming appointment, and her
verified patient login linked to her record. The patient app then reads all of it. A second run
adds nothing.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from flask.testing import FlaskClient

from mediease_api.delivery.cli import seed
from mediease_api.delivery.cli.seed_portal import CLINIC_NAME, PATIENT_EMAIL, SLUG
from tests.conftest import TEST_IP_SALT, TEST_SIGNING_KEY, SetEnv, UowFactory, make_db_app

PASSWORD = "local-demo-password"
# Only this part of the seed (and the plain one).
ARGS = ["--password", PASSWORD, "--without-ops-history", "--without-desk-history"]


@pytest.fixture
def patient(
    uow_factory: UowFactory,  # empties every table afterwards
    set_env: SetEnv,
    migrated_database_url: str,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> tuple[FlaskClient, str]:
    set_env(
        {
            "APP_ENV": "local",
            "DATABASE_URL": migrated_database_url,
            "JWT_SIGNING_KEY": TEST_SIGNING_KEY,
            "AUDIT_IP_SALT": TEST_IP_SALT,
            "BLOB_LOCAL_DIR": str(tmp_path / "blobs"),
        }
    )
    assert seed.main(ARGS) == 0
    out = capsys.readouterr().out
    client = make_db_app(migrated_database_url).test_client()
    signed_in = client.post(
        "/api/v1/portal/auth/sign-in", json={"email": PATIENT_EMAIL, "password": PASSWORD}
    )
    assert signed_in.status_code == 200, signed_in.get_json()
    return client, out


def _items(client: FlaskClient, path: str) -> list[dict[str, object]]:
    response = client.get(path)
    assert response.status_code == 200, response.get_json()
    items: list[dict[str, object]] = response.get_json()["items"]
    return items


def test_m10_p4_the_seed_gives_a_linked_patient_her_history(
    patient: tuple[FlaskClient, str],
) -> None:
    client, out = patient
    assert f"imported '{SLUG}' with patient login {PATIENT_EMAIL}" in out

    me = client.get("/api/v1/portal/me").get_json()
    assert me["account"]["email_verified"] is True

    links = _items(client, "/api/v1/portal/links")
    assert [link["clinic"]["name"] for link in links] == [CLINIC_NAME]  # type: ignore[index]

    assert len(_items(client, "/api/v1/portal/prescriptions")) == 5
    bills = _items(client, "/api/v1/portal/bills")
    assert sorted(tuple(b["payment_modes"]) for b in bills) == sorted(  # type: ignore[arg-type]
        [("CASH",), ("UPI",), ("CASH", "UPI"), ("CARD",), ()]
    )
    assert [b["balance_paise"] for b in bills if not b["payment_modes"]] == [50000]

    groups = _items(client, "/api/v1/portal/appointments")
    statuses = [a["status"] for g in groups for a in g["appointments"]]  # type: ignore[attr-defined]
    assert "COMPLETED" in statuses and "BOOKED" in statuses, statuses
    summary = client.get("/api/v1/portal/notifications/summary").get_json()
    assert summary["unread"] >= 1


def test_m10_p4_seeding_again_adds_no_second_patient_clinic(
    patient: tuple[FlaskClient, str],
    capsys: pytest.CaptureFixture[str],
) -> None:
    client, _ = patient
    assert seed.main(ARGS) == 0
    assert "patient login" not in capsys.readouterr().out
    assert len(_items(client, "/api/v1/portal/prescriptions")) == 5

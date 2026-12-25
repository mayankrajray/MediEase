"""``make seed``'s locked consultation for the doctor on PostgreSQL (M10-P5b, issue #110).

The seed gives ``sample-clinic``'s doctor one more invented patient with three visits; the latest,
nine days ago, is locked and written up in full, its follow-up is past and that follow-up's
reminder failed, and it carries an addendum. The doctor reads it through the API the consultation
screen uses. A second run adds nothing.
"""

from __future__ import annotations

from pathlib import Path
from uuid import UUID

import pytest
from flask.testing import FlaskClient

from mediease_api.delivery.cli import seed
from mediease_api.delivery.cli.seed_desk import DOCTOR
from mediease_api.delivery.cli.seed_doctor import ADDENDUM, PATIENT_NAME, PHONE, VISIT_DAYS
from mediease_api.domain.shared.phone import PhoneNumber
from tests.conftest import TEST_IP_SALT, TEST_SIGNING_KEY, SetEnv, UowFactory, make_db_app

PASSWORD = "local-demo-password"
ARGS = ["--password", PASSWORD, "--without-ops-history", "--without-portal-history"]


@pytest.fixture
def seeded(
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
        "/api/v1/auth/sign-in", json={"identifier": DOCTOR, "password": PASSWORD}
    )
    assert signed_in.status_code == 200, signed_in.get_json()
    return client, out


def _patient(uow_factory: UowFactory) -> tuple[UUID, UUID, list[UUID]]:
    """The clinic, the seeded patient and their visits, newest first."""
    with uow_factory() as uow:
        clinic = uow.clinics.get_by_slug(seed.DEMO_SLUG)
        assert clinic is not None
        staff = uow.tenant(clinic.id)
        found = [
            p
            for p in staff.patients.find_by_phones({PhoneNumber.parse(PHONE)})
            if p.full_name == PATIENT_NAME
        ]
        assert len(found) == 1
        visits = staff.visits.list_for_patient(found[0].id, limit=10)
        return clinic.id, found[0].id, [v.id for v in visits]


def _get(client: FlaskClient, path: str, clinic: UUID) -> dict[str, object]:
    # The seeded doctor also works at sample-clinic-two, so the request names its clinic.
    response = client.get(path, headers={"X-Clinic-ID": str(clinic)})
    assert response.status_code == 200, response.get_json()
    body: dict[str, object] = response.get_json()
    return body


def test_m10_p5b_the_seed_gives_the_doctor_a_locked_consultation(
    seeded: tuple[FlaskClient, str], uow_factory: UowFactory
) -> None:
    client, out = seeded
    assert "added a locked consultation for the doctor at 'sample-clinic'" in out
    clinic, patient, visits = _patient(uow_factory)
    assert len(visits) == len(VISIT_DAYS)

    consultation = _get(client, f"/api/v1/visits/{visits[0]}", clinic)
    latest = consultation["visit"]
    assert isinstance(latest, dict)
    assert latest["status"] == "COMPLETED"
    assert latest["is_locked"] is True
    assert latest["findings"] and latest["notes"]
    vitals = latest["vitals"]
    assert isinstance(vitals, dict) and vitals["bp_systolic"] == 128
    addenda = latest["addenda"]
    assert isinstance(addenda, list) and [a["body"] for a in addenda] == [ADDENDUM]

    rx = consultation["prescriptions"]
    assert isinstance(rx, list) and len(rx) == 1
    assert rx[0]["status"] == "ISSUED" and len(rx[0]["items"]) == 2

    reminders = _get(client, f"/api/v1/patients/{patient}/reminders", clinic)["items"]
    assert isinstance(reminders, list)
    failed = [r for r in reminders if r["prescription_id"] == rx[0]["id"]]
    assert [r["status"] for r in failed] == ["FAILED"]

    pending = _get(client, "/api/v1/follow-ups/pending?limit=100", clinic)["items"]
    assert PATIENT_NAME in {item["patient_name"] for item in pending}  # type: ignore[attr-defined]


def test_m10_p5b_seeding_again_adds_nothing_for_the_doctor(
    seeded: tuple[FlaskClient, str],
    uow_factory: UowFactory,
    capsys: pytest.CaptureFixture[str],
) -> None:
    before = _patient(uow_factory)

    assert seed.main(ARGS) == 0
    assert "locked consultation" not in capsys.readouterr().out
    assert _patient(uow_factory) == before

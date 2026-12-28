"""``make seed``'s ops console history on PostgreSQL (M10-P2c, issue #102).

The seed imports four invented clinics with weeks of history, puts each on a plan, suspends one,
adds held-back and priced WhatsApp messages, and one application in each review queue; the ops
console then reads all of it. A second run adds nothing.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from flask.testing import FlaskClient

from mediease_api.delivery.cli import seed
from mediease_api.delivery.cli.seed_ops import OPS_CLINICS, _days_ago, _tz
from tests.conftest import TEST_IP_SALT, TEST_SIGNING_KEY, SetEnv, UowFactory, make_db_app

USAGE = "/api/v1/ops/clinic-usage"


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
    assert seed.main(["--password", "local-demo-password"]) == 0
    out = capsys.readouterr().out
    ops = make_db_app(migrated_database_url).test_client()
    signed_in = ops.post(
        "/api/v1/auth/sign-in",
        json={"identifier": "ops@mediease.example", "password": "local-demo-password"},
    )
    assert signed_in.status_code == 200, signed_in.get_json()
    return ops, out


def test_m10_p2c_the_seed_gives_the_ops_console_weeks_of_history(
    seeded: tuple[FlaskClient, str],
) -> None:
    ops, out = seeded
    for clinic in OPS_CLINICS:
        assert f"imported '{clinic.slug}'" in out

    usage = ops.get(f"{USAGE}?weeks=12").get_json()
    rows = {c["slug"]: c for c in usage["clinics"]}
    # The current week has only the days before today, so on a Monday its visits are not made
    # (seed_ops._days_ago); the count follows the same rule as the seed.
    weekday = datetime.now(_tz()).weekday()
    for clinic in OPS_CLINICS:
        row = rows[clinic.slug]
        visits = len(_days_ago(clinic.weekly, weekday))
        weekly = [w["counts"]["visits"] for w in row["weeks"]]
        assert sum(weekly) == visits, clinic.slug
        assert row["totals"]["bills"] == visits
        assert 0 < row["totals"]["prescriptions"] <= visits
        assert row["health"]["not_sent"] == len(clinic.not_sent)
        assert row["staff"]["owners"] == 1 and row["staff"]["doctors"] == 1
        assert row["staff"]["front_desk"] == (0 if clinic.plan.value == "SOLO" else 1)
    assert usage["summary"]["not_sent"] >= sum(len(c.not_sent) for c in OPS_CLINICS)

    clinics = {c["slug"]: c for c in ops.get("/api/v1/ops/clinics").get_json()["items"]}
    for clinic in OPS_CLINICS:
        assert clinics[clinic.slug]["subscription"]["plan"] == clinic.plan.value
        expected = "SUSPENDED" if clinic.suspend else "ACTIVE"
        assert clinics[clinic.slug]["status"] == expected, clinic.slug

    month = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m")
    costs = ops.get(f"/api/v1/ops/messaging-costs?month={month}").get_json()
    delivered = {c["clinic_name"]: c["messages"] for c in costs["clinics"]}
    for clinic in OPS_CLINICS:
        if clinic.delivered:
            assert delivered[clinic.name] == clinic.delivered
    assert costs["cost_paise"] > 0

    for queue in ("waiting", "review", "decided"):
        items = ops.get(f"/api/v1/ops/applications?queue={queue}").get_json()["items"]
        assert len(items) == 1, queue


def test_m10_p2c_seeding_again_adds_no_ops_history(
    seeded: tuple[FlaskClient, str], capsys: pytest.CaptureFixture[str]
) -> None:
    assert seed.main(["--password", "local-demo-password"]) == 0
    out = capsys.readouterr().out
    assert "imported" not in out
    assert "WhatsApp messages" not in out
    assert "clinic applications" not in out

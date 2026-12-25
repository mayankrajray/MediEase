"""``make seed``'s front desk history on PostgreSQL (M10-P5a, issue #108).

The seed gives ``sample-clinic`` 18 more invented patients and about six weeks of visits, each
prescribed and billed (most paid, a few due or part paid), follow-ups due and ahead, a queue for
today and bookings in the coming days. The front desk then reads it through the API. A second
run writes no more history and does not book today's patients twice.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from flask.testing import FlaskClient

from mediease_api.delivery.cli import seed
from mediease_api.delivery.cli.seed_desk import DESK, PEOPLE, TIMEZONE, TODAY
from mediease_api.domain.appointments.status import AppointmentStatus
from mediease_api.domain.shared.time import local_date
from tests.conftest import TEST_IP_SALT, TEST_SIGNING_KEY, SetEnv, UowFactory, make_db_app

PASSWORD = "local-demo-password"
ARGS = [
    "--password",
    PASSWORD,
    "--without-ops-history",
    "--without-portal-history",
    "--without-doctor-history",
]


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
    signed_in = client.post("/api/v1/auth/sign-in", json={"identifier": DESK, "password": PASSWORD})
    assert signed_in.status_code == 200, signed_in.get_json()
    return client, out


def _json(client: FlaskClient, path: str) -> dict[str, object]:
    response = client.get(path)
    assert response.status_code == 200, response.get_json()
    body: dict[str, object] = response.get_json()
    return body


def _today_appointments(uow_factory: UowFactory) -> dict[str, AppointmentStatus]:
    """Today's appointments at sample-clinic, by patient name."""
    with uow_factory() as uow:
        clinic = uow.clinics.get_by_slug(seed.DEMO_SLUG)
        assert clinic is not None
        staff = uow.tenant(clinic.id)
        today = local_date(datetime.now(UTC), TIMEZONE)
        sessions = staff.sessions.list_for_date(today)
        booked = staff.appointments.list_for_sessions([s.id for s in sessions]) if sessions else []
        names = {p.id: p.full_name for p in staff.patients.get_many({a.patient_id for a in booked})}
        return {names[a.patient_id]: a.status for a in booked}


def test_m10_p5a_the_seed_gives_the_front_desk_a_working_clinic(
    seeded: tuple[FlaskClient, str], uow_factory: UowFactory
) -> None:
    client, out = seeded
    assert "added about six weeks of visits and bills to 'sample-clinic'" in out

    with uow_factory() as uow:
        clinic = uow.clinics.get_by_slug(seed.DEMO_SLUG)
        assert clinic is not None
        assert uow.tenant(clinic.id).patients.count() == 6 + sum(
            1 for p in PEOPLE if not p.existing
        )

    pending = _json(client, "/api/v1/follow-ups/pending?limit=50")["items"]
    due = {item["patient_name"] for item in pending}  # type: ignore[attr-defined, index]
    assert {"Deepa Nair", "Bina Shah", "Suresh Yadav", "Priya Malhotra", "Tanvir Ali"} <= due

    dues = _json(client, "/api/v1/clinic/dues")
    owing = {i["patient"]["full_name"]: i["due_paise"] for i in dues["items"]}  # type: ignore[attr-defined, index]
    assert {"Chetan Verma", "Hemant Kulkarni", "Divya Reddy", "Omkar Patil"} <= set(owing)
    assert owing["Omkar Patil"] < 50_000  # part paid in cash

    today = _today_appointments(uow_factory)
    queued = {p.full_name for p in PEOPLE if p.ref in {e.ref for e in TODAY}}
    if "no session left today" not in out:
        assert queued <= set(today), today
        assert AppointmentStatus.BOOKED in today.values()


def test_m10_p5a_seeding_again_adds_no_history_and_no_second_booking(
    seeded: tuple[FlaskClient, str], uow_factory: UowFactory, capsys: pytest.CaptureFixture[str]
) -> None:
    client, _ = seeded
    before = _json(client, "/api/v1/clinic/dues")
    today = _today_appointments(uow_factory)

    assert seed.main(ARGS) == 0
    assert "six weeks" not in capsys.readouterr().out
    assert _json(client, "/api/v1/clinic/dues") == before
    assert _today_appointments(uow_factory) == today


def test_m10_p5a_the_history_reaches_six_weeks_back_and_skips_sundays(
    seeded: tuple[FlaskClient, str], uow_factory: UowFactory
) -> None:
    with uow_factory() as uow:
        clinic = uow.clinics.get_by_slug(seed.DEMO_SLUG)
        assert clinic is not None
        staff = uow.tenant(clinic.id)
        today = local_date(datetime.now(UTC), clinic.timezone)
        days: set[date] = set()
        for back in range(1, 45):
            day = today - timedelta(days=back)
            ids = [s.id for s in staff.sessions.list_for_date(day)]
            booked = staff.appointments.list_for_sessions(ids) if ids else []
            if any(a.status is AppointmentStatus.COMPLETED for a in booked):
                days.add(day)
        assert max((today - d).days for d in days) >= 40
        # Every week has visits; none on a Sunday but the plain seed's overdue follow-up's day.
        assert len(days) >= 18
        overdue = today - timedelta(days=10)
        assert all(d.weekday() != 6 for d in days if d != overdue), sorted(days)

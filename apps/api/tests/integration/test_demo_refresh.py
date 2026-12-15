"""``make demo-refresh`` (issue #88) against a real migrated database.

The demo clinic is imported on one day and refreshed ten days later, again the same day, and
the day after, each with a fixed clock, so the counts below follow from the bundled CSV files.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import Engine, create_engine, text

from mediease_api import bootstrap
from mediease_api.bootstrap import SeedDependencies
from mediease_api.config.settings import AppEnv, AppSettings, load_settings
from mediease_api.delivery.cli import demo_refresh, import_clinic
from tests.conftest import TEST_IP_SALT, TEST_SIGNING_KEY, SetEnv, UowFactory
from tests.fakes import FakeClock

SLUG = "kesar-bagh-family-clinic"
PASSWORD = "import-test-password-1"
# 09:00 in Lucknow: before every session of the day starts.
IMPORTED = datetime(2026, 11, 10, 3, 30, tzinfo=UTC)
REFRESHED = IMPORTED + timedelta(days=10)


@pytest.fixture
def refresh_env(
    set_env: SetEnv, migrated_database_url: str, uow_factory: UowFactory
) -> dict[str, str]:
    # uow_factory empties the tables before each test.
    env = {
        "APP_ENV": "local",
        "DATABASE_URL": migrated_database_url,
        "JWT_SIGNING_KEY": TEST_SIGNING_KEY,
        "AUDIT_IP_SALT": TEST_IP_SALT,
    }
    set_env(env)
    return env


@pytest.fixture
def db(migrated_database_url: str) -> Iterator[Engine]:
    engine = create_engine(migrated_database_url)
    yield engine
    engine.dispose()


@pytest.fixture
def at(monkeypatch: pytest.MonkeyPatch) -> Callable[[datetime], None]:
    """Run the commands as if it were ``when``."""

    def set_time(when: datetime) -> None:
        real = bootstrap.build_seed_dependencies

        def build(settings: AppSettings) -> SeedDependencies:
            deps = real(settings)
            return SeedDependencies(
                uow=deps.uow, clock=FakeClock(when), ids=deps.ids, hasher=deps.hasher
            )

        monkeypatch.setattr(import_clinic, "build_seed_dependencies", build)
        monkeypatch.setattr(demo_refresh, "build_seed_dependencies", build)

    return set_time


def _count(db: Engine, sql: str) -> int:
    with db.connect() as conn:
        return int(conn.execute(text(sql)).scalar_one())


def _status(db: Engine, status: str) -> int:
    return _count(db, f"SELECT count(*) FROM appointments WHERE status = '{status}'")


def test_88_a_refresh_fills_the_days_since_the_import_today_and_the_week_ahead(
    refresh_env: dict[str, str],
    at: Callable[[datetime], None],
    db: Engine,
    capsys: pytest.CaptureFixture[str],
) -> None:
    at(IMPORTED)
    assert import_clinic.main(["--demo", "--password", PASSWORD]) == 0
    capsys.readouterr()
    assert _status(db, "COMPLETED") == 26

    at(REFRESHED)
    assert demo_refresh.main(["--dry-run"]) == 0
    assert "dry run, nothing written" in capsys.readouterr().out
    assert _status(db, "COMPLETED") == 26

    assert demo_refresh.main([]) == 0
    out = capsys.readouterr().out
    assert f"clinic '{SLUG}' refreshed" in out
    # The demo's visits from today-10 on (V05-V26), on the days after the import. Four of those
    # patients still hold the import's own bookings that day (no worker ran to mark them no-show),
    # so they are left as they are.
    assert "18 past visits" in out
    assert "4 past visits already booked" in out
    assert "4 today's queue" in out
    assert "10 upcoming appointments" in out
    assert _status(db, "COMPLETED") == 26 + 18
    assert _count(db, "SELECT count(*) FROM visits WHERE status = 'COMPLETED'") == 26 + 18
    assert _count(db, "SELECT count(*) FROM bills WHERE status = 'ISSUED'") == 26 + 18
    # The bill numbers carry on from the import's, without gaps.
    assert _count(db, "SELECT max(seq) FROM bills") == 26 + 18
    assert _status(db, "ARRIVED") == 3
    # The import's 10 (never swept here), today's one not yet arrived, and the week ahead.
    assert _status(db, "BOOKED") == 10 + 1 + 10
    # Nothing about the past or today's queue is messaged now.
    assert (
        _count(
            db,
            "SELECT count(*) FROM jobs WHERE kind IN ('send_rx_link', 'send_booking_confirmation')",
        )
        == 0
    )

    # Again the same day: nothing new.
    assert demo_refresh.main([]) == 0
    out = capsys.readouterr().out
    assert "0 past visits" in out
    assert "4 today's queue already booked" in out
    assert "10 upcoming already booked" in out
    assert _status(db, "COMPLETED") == 26 + 18
    assert _status(db, "BOOKED") == 21

    # The next day: yesterday's demo visits (V24-V26) and a new queue.
    at(REFRESHED + timedelta(days=1))
    assert demo_refresh.main([]) == 0
    out = capsys.readouterr().out
    assert "3 past visits" in out
    assert "4 today's queue" in out
    assert _status(db, "COMPLETED") == 26 + 18 + 3


def test_88_without_the_demo_clinic_nothing_is_written(
    refresh_env: dict[str, str],
    at: Callable[[datetime], None],
    db: Engine,
    capsys: pytest.CaptureFixture[str],
) -> None:
    at(REFRESHED)
    assert demo_refresh.main([]) == 1
    err = capsys.readouterr().err
    assert f"no clinic '{SLUG}' here; import it first" in err
    assert "nothing written" in err
    assert _count(db, "SELECT count(*) FROM appointments") == 0


def test_88_after_the_evening_session_there_is_no_queue_but_the_rest_is_added(
    refresh_env: dict[str, str],
    at: Callable[[datetime], None],
    db: Engine,
    capsys: pytest.CaptureFixture[str],
) -> None:
    at(IMPORTED)
    assert import_clinic.main(["--demo", "--password", PASSWORD]) == 0
    # 21:00 in Lucknow: every session of the day has ended.
    at(REFRESHED + timedelta(hours=12))
    capsys.readouterr()
    assert demo_refresh.main([]) == 0
    out = capsys.readouterr().out
    assert "has no session left today" in out
    assert "today's queue already" not in out
    assert "10 upcoming appointments" in out
    assert _status(db, "ARRIVED") == 0


def test_88_production_asks_for_the_slug_before_writing(
    refresh_env: dict[str, str],
    at: Callable[[datetime], None],
    db: Engine,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    at(IMPORTED)
    assert import_clinic.main(["--demo", "--password", PASSWORD]) == 0
    at(REFRESHED)
    local = load_settings()
    monkeypatch.setattr(
        demo_refresh,
        "load_settings",
        lambda: local.model_copy(update={"APP_ENV": AppEnv.PRODUCTION}),
    )
    booked = _status(db, "BOOKED")
    assert demo_refresh.main([], ask=lambda prompt: "something-else") == 2
    assert "not confirmed" in capsys.readouterr().err
    assert _status(db, "BOOKED") == booked

    assert demo_refresh.main(["--confirm", SLUG]) == 0
    assert _status(db, "BOOKED") > booked


# --- Issue #92: the nightly job's daily mode, the second clinic and the safety checks ----------


def test_92_daily_mode_adds_4_to_8_visits_a_day_and_only_bookings_today(
    refresh_env: dict[str, str],
    at: Callable[[datetime], None],
    db: Engine,
    capsys: pytest.CaptureFixture[str],
) -> None:
    at(IMPORTED)
    assert import_clinic.main(["--demo", "--password", PASSWORD]) == 0
    # The nightly run, 00:05 in Lucknow, three days later: three days to fill.
    midnight = datetime(2026, 11, 12, 18, 35, tzinfo=UTC)
    at(midnight)
    capsys.readouterr()
    before = _status(db, "COMPLETED")
    assert demo_refresh.main(["--daily"]) == 0
    out = capsys.readouterr().out
    added = _status(db, "COMPLETED") - before
    skipped = int(next((x.split()[1] for x in out.splitlines() if "past visits skipped" in x), "0"))
    assert 3 * 4 <= added + skipped <= 3 * 8
    assert added >= 3 * 2
    # Midnight: today's patients are booked, nobody has arrived.
    assert _status(db, "ARRIVED") == 0
    assert "4 today's queue" in out
    # The same night again adds nothing.
    assert demo_refresh.main(["--daily"]) == 0
    assert _status(db, "COMPLETED") == before + added


def test_92_the_second_demo_clinic_is_created_once_with_its_logins_in_an_owner_only_file(
    refresh_env: dict[str, str],
    at: Callable[[datetime], None],
    db: Engine,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    at(IMPORTED)
    logins = tmp_path / "logins" / "aravali.txt"
    args = ["--slug", demo_refresh.ARAVALI, "--create", "--logins-file", str(logins)]
    assert demo_refresh.main(args) == 0
    out = capsys.readouterr().out
    assert f"clinic '{demo_refresh.ARAVALI}' created" in out
    assert "password" not in out.lower() or "saved to" in out
    assert (logins.stat().st_mode & 0o777) == 0o600
    body = logins.read_text(encoding="utf-8")
    assert "mahesh.choudhary.aravali-family-health-clinic@mediease.care" in body
    assert _count(db, "SELECT count(*) FROM clinics") == 1
    # Invented phones only: every patient's number starts +915, which no Indian mobile does.
    assert _count(db, "SELECT count(*) FROM patients WHERE phone_e164 NOT LIKE '+915%'") == 0
    # The next night refreshes it instead of creating it again.
    at(REFRESHED)
    assert demo_refresh.main([*args, "--daily"]) == 0
    assert "refreshed" in capsys.readouterr().out
    assert _count(db, "SELECT count(*) FROM clinics") == 1


def test_92_a_slug_that_is_not_a_bundled_demo_clinic_is_refused(
    refresh_env: dict[str, str],
    at: Callable[[datetime], None],
    capsys: pytest.CaptureFixture[str],
) -> None:
    at(REFRESHED)
    assert demo_refresh.main(["--slug", "verma-clinic", "--daily"]) == 1
    assert "not a bundled demo clinic; refused" in capsys.readouterr().err


def test_92_a_demo_slug_with_foreign_staff_is_refused_and_nothing_is_written(
    refresh_env: dict[str, str],
    at: Callable[[datetime], None],
    db: Engine,
    capsys: pytest.CaptureFixture[str],
) -> None:
    at(IMPORTED)
    assert import_clinic.main(["--demo", "--password", PASSWORD]) == 0
    # Someone not in the demo files joins the clinic: it is no longer treated as a demo clinic.
    with db.begin() as conn:
        conn.execute(
            text(
                "UPDATE users SET email = 'someone.else@example.test' "
                "WHERE email = 'mentor.desk@demo-clinic.example'"
            )
        )
    at(REFRESHED)
    capsys.readouterr()
    booked = _status(db, "BOOKED")
    assert demo_refresh.main(["--daily"]) == 1
    assert "not a demo clinic, so nothing is written" in capsys.readouterr().err
    assert _status(db, "BOOKED") == booked

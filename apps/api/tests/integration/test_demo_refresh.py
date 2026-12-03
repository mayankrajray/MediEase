"""``make demo-refresh`` (issue #88) against a real migrated database.

The demo clinic is imported on one day and refreshed ten days later, again the same day, and
the day after, each with a fixed clock, so the counts below follow from the bundled CSV files.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta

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

"""scripts/demo-daily.sh (issue #92): the list, the one new clinic, failures. A stub stands in for
the container (DEMO_RUN), so no database or docker is needed."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[4] / "scripts" / "demo-daily.sh"
DAY = 86400
NEW = "aravali-family-health-clinic"

pytestmark = pytest.mark.skipif(shutil.which("bash") is None, reason="needs bash")


def _run(tmp: Path, *, now: int, fail: str = "") -> subprocess.CompletedProcess[str]:
    stub = tmp / "stub.sh"
    stub.write_text(
        "#!/usr/bin/env bash\n"
        f'echo "$*" >> "{tmp}/calls"\n'
        f'[ "$1" = "{fail}" ] && {{ echo "demo-refresh: refused"; exit 1; }}\n'
        "echo \"demo-refresh: clinic '$1' refreshed\"\n",
        encoding="utf-8",
    )
    stub.chmod(0o755)
    env = {
        **os.environ,
        "DEMO_RUN": str(stub),
        "DEMO_LIST": str(tmp / "list.txt"),
        "DEMO_STATE_DIR": str(tmp / "state"),
        "DEMO_LOGINS_DIR": str(tmp / "logins"),
        "DEMO_NOW": str(now),
    }
    return subprocess.run(
        ["bash", str(SCRIPT)], env=env, capture_output=True, text=True, check=False
    )


def _calls(tmp: Path) -> list[str]:
    path = tmp / "calls"
    return path.read_text(encoding="utf-8").splitlines() if path.exists() else []


def test_92_only_the_listed_slugs_are_refreshed_and_comments_are_ignored(tmp_path: Path) -> None:
    (tmp_path / "list.txt").write_text(
        "# my demo clinics\nkesar-bagh-family-clinic\n\n  kesar-bagh-family-clinic  # again\n",
        encoding="utf-8",
    )
    result = _run(tmp_path, now=1_000 * DAY)
    assert result.returncode == 0, result.stdout + result.stderr
    assert _calls(tmp_path) == ["kesar-bagh-family-clinic --daily"]
    assert "demo-daily: done" in result.stdout


def test_92_the_new_clinic_is_created_once_after_30_days_and_added_to_the_list(
    tmp_path: Path,
) -> None:
    (tmp_path / "list.txt").write_text("kesar-bagh-family-clinic\n", encoding="utf-8")
    start = 1_000 * DAY
    _run(tmp_path, now=start)
    _run(tmp_path, now=start + 29 * DAY)
    assert not any("--create" in c for c in _calls(tmp_path))
    _run(tmp_path, now=start + 30 * DAY)
    assert f"{NEW} --create" in _calls(tmp_path)
    assert NEW in (tmp_path / "list.txt").read_text(encoding="utf-8").split()
    _run(tmp_path, now=start + 31 * DAY)
    assert sum("--create" in c for c in _calls(tmp_path)) == 1
    assert f"{NEW} --daily" in _calls(tmp_path)


def test_92_a_refused_clinic_fails_the_run_but_the_others_still_run(tmp_path: Path) -> None:
    (tmp_path / "list.txt").write_text("verma-clinic\nkesar-bagh-family-clinic\n", encoding="utf-8")
    result = _run(tmp_path, now=1_000 * DAY, fail="verma-clinic")
    assert result.returncode == 1
    assert "failed for verma-clinic" in result.stdout
    assert "kesar-bagh-family-clinic --daily" in _calls(tmp_path)


def test_92_without_a_list_nothing_runs(tmp_path: Path) -> None:
    result = _run(tmp_path, now=1_000 * DAY)
    assert result.returncode == 0
    assert "no list" in result.stdout and _calls(tmp_path) == []

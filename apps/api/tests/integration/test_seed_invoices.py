"""``make seed``'s last-month invoices on PostgreSQL (M8-P5, issue #122).

Both sample clinics get last month's draft from the month-end job's own code, with the usage the
seed wrote to the ledger; ops see the drafts and the owners see none until they are issued. A
second run adds nothing.
"""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path

import pytest

from mediease_api.delivery.cli import seed
from mediease_api.delivery.cli.seed_invoices import CLINICS
from mediease_api.domain.invoicing.invoice import InvoiceStatus, LineKind
from mediease_api.domain.invoicing.usage import billing_period, previous_period
from tests.conftest import TEST_IP_SALT, TEST_SIGNING_KEY, SetEnv, UowFactory

PASSWORD = "local-demo-password"
ARGS = [
    "--password",
    PASSWORD,
    "--without-ops-history",
    "--without-portal-history",
    "--without-desk-history",
    "--without-doctor-history",
]


@pytest.fixture
def seeded(
    uow_factory: UowFactory,  # empties every table afterwards
    set_env: SetEnv,
    migrated_database_url: str,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> str:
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
    return capsys.readouterr().out


def test_m8_p5_seed_drafts_last_month_for_both_sample_clinics(
    seeded: str, uow_factory: UowFactory
) -> None:
    with uow_factory() as uow:
        drafts = []
        for slug, messages in CLINICS:
            clinic = uow.clinics.get_by_slug(slug)
            assert clinic is not None
            period = previous_period(billing_period(datetime.now(UTC), clinic.timezone))
            invoice = uow.tenant(clinic.id).invoices.for_period(period)
            assert invoice is not None, slug
            usage = uow.tenant(clinic.id).usage.for_period(period)
            drafts.append((slug, invoice, len(usage), messages))
    for slug, invoice, ledger_rows, _ in drafts:
        assert invoice.status is InvoiceStatus.DRAFT
        kinds = [line.kind for line in invoice.lines]
        assert kinds[0] is LineKind.SUBSCRIPTION, slug
        # The trial ended on the 10th, so the plan is charged by days.
        assert "days)" in invoice.lines[0].description
        assert invoice.unrecorded_messages == 0
        if ledger_rows:
            assert LineKind.WHATSAPP in kinds and LineKind.MARKUP in kinds
    assert drafts[0][2] == drafts[0][3]  # sample-clinic has patients: every message is billed
    assert f"drafted the MediEase invoice for {CLINICS[0][0]}" in seeded


def test_m8_p5_seeding_again_adds_no_invoice(
    seeded: str, uow_factory: UowFactory, capsys: pytest.CaptureFixture[str]
) -> None:
    assert seed.main(ARGS) == 0
    assert "drafted the MediEase invoice" not in capsys.readouterr().out
    with uow_factory() as uow:
        for slug, _ in CLINICS:
            clinic = uow.clinics.get_by_slug(slug)
            assert clinic is not None
            assert len(uow.tenant(clinic.id).invoices.list(list(InvoiceStatus))) == 1

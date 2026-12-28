"""Migration tests against a throwaway PostgreSQL database (ADR-0004).

Each test creates its own database and drops it afterwards, so downgrades
never touch the developer's data. Proves the history has one head, upgrades
and downgrades cleanly, creates exactly the documented tables, matches the
SQLAlchemy models, and that env.py takes its URL from the settings.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from mediease_api.adapters.db.models import Base
from tests.conftest import ALEMBIC_INI, SetEnv, scratch_database

HEAD = "0049"
M1_TABLES = ["alembic_version", "clinic_memberships", "clinics", "doctors", "users"]
M1_P2_TABLES = sorted([*M1_TABLES, "refresh_tokens"])
M1_P4_TABLES = sorted([*M1_P2_TABLES, "audit_events"])
M1_P5_TABLES = sorted([*M1_P4_TABLES, "onboarding_checklists"])
M2_P1_TABLES = sorted([*M1_P5_TABLES, "patients"])
M3_P1_TABLES = sorted([*M2_P1_TABLES, "doctor_schedules", "schedule_exceptions", "sessions"])
M3_P2_TABLES = sorted([*M3_P1_TABLES, "appointment_status_history", "appointments"])
M4_P1_TABLES = sorted([*M3_P2_TABLES, "visit_addenda", "visits"])
M4_P2_TABLES = sorted([*M4_P1_TABLES, "prescription_items", "prescriptions"])
M4_P3_TABLES = sorted([*M4_P2_TABLES, "rx_favourites", "rx_templates"])
M4_P5_TABLES = sorted([*M4_P3_TABLES, "patient_links", "public_rate_limits"])
M5_P1_TABLES = sorted([*M4_P5_TABLES, "jobs"])
M5_P2_TABLES = sorted([*M5_P1_TABLES, "messages"])
M5_P3_TABLES = sorted([*M5_P2_TABLES, "webhook_events"])
M5_P4_TABLES = sorted([*M5_P3_TABLES, "reminders"])
M6A_P3_TABLES = sorted(
    [*M5_P4_TABLES, "external_identities", "patient_accounts", "patient_refresh_tokens"]
)
M6A_P4_TABLES = sorted([*M6A_P3_TABLES, "email_tokens"])
M6A_P7_TABLES = sorted([*M6A_P4_TABLES, "notification_preferences", "notifications"])
M6B_P1_TABLES = sorted([*M6A_P7_TABLES, "patient_account_links", "patient_portal_invites"])
M6B_P3_TABLES = sorted([*M6B_P1_TABLES, "medicine_reminder_prefs"])
M6B_P3B_TABLES = sorted([*M6B_P3_TABLES, "dose_records"])
M6B_P4_TABLES = sorted([*M6B_P3B_TABLES, "booking_requests"])
M6B_P6_TABLES = sorted(
    [*M6B_P4_TABLES, "patient_notifications", "patient_notification_preferences"]
)
M6C_P1_TABLES = sorted([*M6B_P6_TABLES, "clinic_application_doctors", "clinic_applications"])
M6C_P2_TABLES = sorted([*M6C_P1_TABLES, "clinic_application_checks"])
M6D_P1_TABLES = sorted([*M6C_P2_TABLES, "clinic_services", "doctor_service_prices"])
M6D_P2_TABLES = sorted([*M6D_P1_TABLES, "bills", "bill_lines"])
M6D_P3_TABLES = sorted([*M6D_P2_TABLES, "payments"])
M6D_P6_TABLES = sorted([*M6D_P3_TABLES, "visit_attachments"])
M6D_P7_TABLES = sorted([*M6D_P6_TABLES, "clinic_subscriptions"])
M7B_TABLES = sorted([*M6D_P7_TABLES, "prescription_uploads"])
M7E_TABLES = sorted([*M7B_TABLES, "push_subscriptions"])
M8_TABLES = sorted(
    [
        *M7E_TABLES,
        "plan_prices",
        "usage_markups",
        "messaging_usage",
        "invoices",
        "invoice_lines",
        "invoice_series",
        "credit_note_series",
        "whatsapp_connections",
    ]
)


@pytest.fixture
def scratch_database_url(database_url: str) -> Iterator[str]:
    with scratch_database(database_url, "mediease_migrations") as url:
        yield url


@pytest.fixture
def alembic_config(scratch_database_url: str, set_env: SetEnv, valid_env: dict[str, str]) -> Config:
    # env.py calls load_settings(), so the target database is chosen through
    # DATABASE_URL exactly as in the migrate container.
    set_env({**valid_env, "APP_ENV": "local", "DATABASE_URL": scratch_database_url})
    return Config(str(ALEMBIC_INI))


def _current_revision(url: str) -> str | None:
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            if not inspect(conn).has_table("alembic_version"):
                return None
            return conn.execute(text("SELECT version_num FROM alembic_version")).scalar()
    finally:
        engine.dispose()


def _tables(url: str) -> list[str]:
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            return sorted(inspect(conn).get_table_names())
    finally:
        engine.dispose()


def test_migration_history_has_a_single_head(alembic_config: Config) -> None:
    assert ScriptDirectory.from_config(alembic_config).get_heads() == [HEAD]


def test_migrations_upgrade_downgrade_upgrade_round_trip(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "head")
    assert _current_revision(scratch_database_url) == HEAD

    command.upgrade(alembic_config, "head")  # re-running is a no-op
    assert _current_revision(scratch_database_url) == HEAD

    command.downgrade(alembic_config, "base")
    assert _current_revision(scratch_database_url) is None
    assert _tables(scratch_database_url) == ["alembic_version"]

    command.upgrade(alembic_config, "head")
    assert _current_revision(scratch_database_url) == HEAD


def test_baseline_creates_no_application_tables(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0001")
    assert _tables(scratch_database_url) == ["alembic_version"]


def test_0002_creates_the_m1_tables(alembic_config: Config, scratch_database_url: str) -> None:
    command.upgrade(alembic_config, "0002")
    assert _tables(scratch_database_url) == M1_TABLES

    command.downgrade(alembic_config, "0001")
    assert _tables(scratch_database_url) == ["alembic_version"]


def _user_columns(url: str) -> set[str]:
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            return {column["name"] for column in inspect(conn).get_columns("users")}
    finally:
        engine.dispose()


def test_0003_adds_credentials_and_refresh_tokens(
    alembic_config: Config, scratch_database_url: str
) -> None:
    credentials = {"password_hash", "failed_login_count", "locked_until", "last_login_at"}
    command.upgrade(alembic_config, "0003")
    assert _tables(scratch_database_url) == M1_P2_TABLES
    assert credentials <= _user_columns(scratch_database_url)

    command.downgrade(alembic_config, "0002")
    assert _tables(scratch_database_url) == M1_TABLES
    assert not credentials & _user_columns(scratch_database_url)


def _views(url: str) -> list[str]:
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            return sorted(inspect(conn).get_view_names())
    finally:
        engine.dispose()


def test_0004_adds_audit_events_and_the_activity_view(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0004")
    assert _tables(scratch_database_url) == M1_P4_TABLES
    assert _views(scratch_database_url) == ["v_clinic_activity"]

    command.downgrade(alembic_config, "0003")
    assert _tables(scratch_database_url) == M1_P2_TABLES
    assert _views(scratch_database_url) == []


def _membership_columns(url: str) -> set[str]:
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            return {c["name"] for c in inspect(conn).get_columns("clinic_memberships")}
    finally:
        engine.dispose()


def test_0005_adds_staff_invites_and_the_onboarding_checklist(
    alembic_config: Config, scratch_database_url: str
) -> None:
    invite = {"invite_token_hash", "invite_expires_at", "invite_accepted_at"}
    command.upgrade(alembic_config, "0005")
    assert _tables(scratch_database_url) == M1_P5_TABLES
    assert invite <= _membership_columns(scratch_database_url)

    command.downgrade(alembic_config, "0004")
    assert _tables(scratch_database_url) == M1_P4_TABLES
    assert not invite & _membership_columns(scratch_database_url)


def _clinic_columns(url: str) -> set[str]:
    engine = create_engine(url)
    try:
        with engine.connect() as conn:
            return {c["name"] for c in inspect(conn).get_columns("clinics")}
    finally:
        engine.dispose()


def test_0006_adds_patients_and_gives_existing_clinics_a_code_prefix(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0005")
    names = {
        "Sample Clinic": "SC",
        "Apollo": "AP",
        "Dr. Rao's Children & Family Clinic": "DRSC",
        "123": "CL",
    }
    engine = create_engine(scratch_database_url)
    try:
        with engine.begin() as conn:
            for n, name in enumerate(names):
                conn.execute(
                    text(
                        "INSERT INTO clinics (id, name, slug, timezone, status, specialties, "
                        "created_at, updated_at) VALUES (gen_random_uuid(), :name, :slug, "
                        "'Asia/Kolkata', 'ACTIVE', '{}', now(), now())"
                    ),
                    {"name": name, "slug": f"migrated-clinic-{n}"},
                )

        command.upgrade(alembic_config, "0006")

        assert _tables(scratch_database_url) == M2_P1_TABLES
        with engine.connect() as conn:
            rows = conn.execute(
                text("SELECT name, patient_code_prefix, next_patient_seq FROM clinics")
            ).all()
        assert {name: (prefix, seq) for name, prefix, seq in rows} == {
            name: (prefix, 1) for name, prefix in names.items()
        }

        command.downgrade(alembic_config, "0005")
        assert _tables(scratch_database_url) == M1_P5_TABLES
        assert not {"patient_code_prefix", "next_patient_seq"} & _clinic_columns(
            scratch_database_url
        )
    finally:
        engine.dispose()


def test_0007_adds_schedules_and_sessions_and_tokens_mode_for_existing_clinics(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0006")
    engine = create_engine(scratch_database_url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO clinics (id, name, slug, timezone, status, specialties, "
                    "patient_code_prefix, created_at, updated_at) VALUES (gen_random_uuid(), "
                    "'Sample Clinic', 'migrated-clinic', 'Asia/Kolkata', 'ACTIVE', '{}', 'SC', "
                    "now(), now())"
                )
            )

        command.upgrade(alembic_config, "0007")

        assert _tables(scratch_database_url) == M3_P1_TABLES
        with engine.connect() as conn:
            modes = conn.execute(text("SELECT booking_mode FROM clinics")).scalars().all()
        assert modes == ["TOKENS"]

        command.downgrade(alembic_config, "0006")
        assert _tables(scratch_database_url) == M2_P1_TABLES
        assert "booking_mode" not in _clinic_columns(scratch_database_url)
    finally:
        engine.dispose()


def test_0008_adds_appointments_whose_indexes_back_the_booking_rules(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0008")
    assert _tables(scratch_database_url) == M3_P2_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            indexes = {i["name"]: i for i in inspect(conn).get_indexes("appointments")}
        assert indexes["uq_appointments_session_id_slot_start_active"]["unique"]
        assert indexes["uq_appointments_session_id_patient_id_active"]["unique"]

        command.downgrade(alembic_config, "0007")
        assert _tables(scratch_database_url) == M3_P1_TABLES
    finally:
        engine.dispose()


def test_0009_adds_visits_and_append_only_addenda(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0009")
    assert _tables(scratch_database_url) == M4_P1_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            triggers = conn.execute(
                text(
                    "SELECT tgname FROM pg_trigger WHERE tgrelid = 'visit_addenda'::regclass"
                    " AND NOT tgisinternal ORDER BY tgname"
                )
            ).scalars()
            assert list(triggers) == [
                "trg_visit_addenda_no_truncate",
                "trg_visit_addenda_no_update_delete",
            ]
            unique = {c["name"] for c in inspect(conn).get_unique_constraints("visits")}
            assert "uq_visits_appointment_id" in unique

        command.downgrade(alembic_config, "0008")
        assert _tables(scratch_database_url) == M3_P2_TABLES
        with engine.connect() as conn:
            gone = conn.execute(
                text("SELECT count(*) FROM pg_proc WHERE proname = 'visit_addenda_append_only'")
            ).scalar()
            assert gone == 0
    finally:
        engine.dispose()


def test_0010_adds_prescriptions_guarded_by_triggers(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0010")
    assert _tables(scratch_database_url) == M4_P2_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            triggers = conn.execute(
                text(
                    "SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN"
                    " ('prescriptions'::regclass, 'prescription_items'::regclass) ORDER BY tgname"
                )
            ).scalars()
            assert list(triggers) == [
                "trg_prescription_items_frozen",
                "trg_prescription_items_no_truncate",
                "trg_prescriptions_immutable",
                "trg_prescriptions_no_truncate",
            ]
            indexes = {i["name"]: i for i in inspect(conn).get_indexes("prescriptions")}
            assert indexes["uq_prescriptions_visit_id_draft"]["unique"]

        command.downgrade(alembic_config, "0009")
        assert _tables(scratch_database_url) == M4_P1_TABLES
        with engine.connect() as conn:
            left = conn.execute(
                text(
                    "SELECT count(*) FROM pg_proc WHERE proname IN"
                    " ('prescriptions_immutable', 'prescription_items_frozen')"
                )
            ).scalar()
            assert left == 0
    finally:
        engine.dispose()


def test_0011_adds_the_doctors_library_and_the_name_index(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0011")
    assert _tables(scratch_database_url) == M4_P3_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            items = {i["name"] for i in inspect(conn).get_indexes("prescription_items")}
            assert "ix_prescription_items_clinic_id_medicine_name" in items
            favs = {i["name"]: i for i in inspect(conn).get_indexes("rx_favourites")}
            assert favs["uq_rx_favourites_doctor_id_name"]["unique"]
        command.downgrade(alembic_config, "0010")
        assert _tables(scratch_database_url) == M4_P2_TABLES
    finally:
        engine.dispose()


def test_0012_gives_every_clinic_a5_prescriptions_and_allows_only_a5_or_a4(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0011")
    engine = create_engine(scratch_database_url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO clinics (id, name, slug, timezone, status, specialties, "
                    "patient_code_prefix, created_at, updated_at) VALUES (gen_random_uuid(), "
                    "'Sample Clinic', 'migrated-clinic', 'Asia/Kolkata', 'ACTIVE', '{}', 'SC', "
                    "now(), now())"
                )
            )

        command.upgrade(alembic_config, "0012")

        with engine.connect() as conn:
            sizes = conn.execute(text("SELECT rx_paper_size FROM clinics")).scalars().all()
            assert sizes == ["A5"]
            checks = {c["name"] for c in inspect(conn).get_check_constraints("clinics")}
            assert "ck_clinics_rx_paper_size" in checks

        command.downgrade(alembic_config, "0011")
        assert "rx_paper_size" not in _clinic_columns(scratch_database_url)
        assert _tables(scratch_database_url) == M4_P3_TABLES
    finally:
        engine.dispose()


def test_0013_adds_patient_links_rate_limits_and_the_layout_version(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0013")
    assert _tables(scratch_database_url) == M4_P5_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            indexes = {i["name"]: i for i in inspect(conn).get_indexes("patient_links")}
            assert indexes["uq_patient_links_prescription_id_active"]["unique"]
            columns = {c["name"] for c in inspect(conn).get_columns("prescriptions")}
            assert "layout_version" in columns
        command.downgrade(alembic_config, "0012")
        assert _tables(scratch_database_url) == M4_P3_TABLES
        with engine.connect() as conn:
            columns = {c["name"] for c in inspect(conn).get_columns("prescriptions")}
            assert "layout_version" not in columns
    finally:
        engine.dispose()


def test_0014_adds_jobs_with_partial_indexes_and_the_health_view(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0014")
    assert _tables(scratch_database_url) == M5_P1_TABLES
    assert "v_job_health" in _views(scratch_database_url)
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            indexes = {i["name"]: i for i in inspect(conn).get_indexes("jobs")}
            assert indexes["uq_jobs_dedupe_key"]["unique"]
            assert {"ix_jobs_claim", "ix_jobs_running", "ix_jobs_clinic_id"} <= set(indexes)
            definition = conn.execute(
                text("SELECT indexdef FROM pg_indexes WHERE indexname = 'uq_jobs_dedupe_key'")
            ).scalar_one()
            # R9c: only live jobs hold their key; a cancelled or dead one does not.
            assert "queued" in definition and "succeeded" in definition
            assert "cancelled" not in definition and "dead" not in definition
            checks = {c["name"] for c in inspect(conn).get_check_constraints("jobs")}
            assert {
                "ck_jobs_state",
                "ck_jobs_kind_format",
                "ck_jobs_attempts_range",
                "ck_jobs_lock_when_running",
                "ck_jobs_system_kind",
            } <= checks
        command.downgrade(alembic_config, "0013")
        assert _tables(scratch_database_url) == M4_P5_TABLES
        assert "v_job_health" not in _views(scratch_database_url)
    finally:
        engine.dispose()


def test_0015_adds_messages_with_unique_keys_and_the_health_view(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0015")
    assert _tables(scratch_database_url) == M5_P2_TABLES
    assert {"v_job_health", "v_message_health"} <= set(_views(scratch_database_url))
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            uniques = {u["name"] for u in inspect(conn).get_unique_constraints("messages")}
            # R6, AC4: one row per idempotency key; P3's webhooks find a row by provider ID.
            assert {"uq_messages_idempotency_key", "uq_messages_provider_message_id"} <= uniques
            indexes = {i["name"] for i in inspect(conn).get_indexes("messages")}
            assert {
                "ix_messages_clinic_id_patient_id",
                "ix_messages_clinic_id_source_type_source_id",
            } <= indexes
            checks = {c["name"] for c in inspect(conn).get_check_constraints("messages")}
            assert {
                "ck_messages_channel",
                "ck_messages_status",
                "ck_messages_sent_has_provider_id",
                "ck_messages_failed_has_code",
                "ck_messages_started_only_queued",
            } <= checks
            columns = {c["name"] for c in inspect(conn).get_columns("messages")}
            # Decision 1A: the number is only ever stored encrypted.
            assert "to_phone_encrypted" in columns and "to_phone_e164" not in columns
        command.downgrade(alembic_config, "0014")
        assert _tables(scratch_database_url) == M5_P1_TABLES
        assert "v_message_health" not in _views(scratch_database_url)
    finally:
        engine.dispose()


def test_0016_adds_webhook_events_and_the_webhook_system_kinds(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0016")
    assert _tables(scratch_database_url) == M5_P3_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            uniques = {u["name"] for u in inspect(conn).get_unique_constraints("webhook_events")}
            assert "uq_webhook_events_event_key" in uniques  # one row per body (R13)
            check = conn.execute(
                text(
                    "SELECT pg_get_constraintdef(oid) FROM pg_constraint"
                    " WHERE conname = 'ck_jobs_system_kind'"
                )
            ).scalar_one()
            assert "process_webhook_event" in check and "reconcile_messages" in check
            columns = {c["name"] for c in inspect(conn).get_columns("v_message_health")}
            assert "unconfirmed_24h" in columns
        command.downgrade(alembic_config, "0015")
        assert _tables(scratch_database_url) == M5_P2_TABLES
        with engine.connect() as conn:
            columns = {c["name"] for c in inspect(conn).get_columns("v_message_health")}
            assert "unconfirmed_24h" not in columns
            check = conn.execute(
                text(
                    "SELECT pg_get_constraintdef(oid) FROM pg_constraint"
                    " WHERE conname = 'ck_jobs_system_kind'"
                )
            ).scalar_one()
            assert "reconcile_messages" not in check
    finally:
        engine.dispose()


def test_0017_adds_reminders_with_one_scheduled_per_chain(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0017")
    assert _tables(scratch_database_url) == M5_P4_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            definition = conn.execute(
                text(
                    "SELECT indexdef FROM pg_indexes"
                    " WHERE indexname = 'uq_reminders_source_id_scheduled'"
                )
            ).scalar_one()
            assert "UNIQUE" in definition and "SCHEDULED" in definition
            kinds = conn.execute(
                text(
                    "SELECT pg_get_constraintdef(oid) FROM pg_constraint"
                    " WHERE conname = 'ck_jobs_system_kind'"
                )
            ).scalar_one()
            assert "schedule_no_shows" in kinds
        command.downgrade(alembic_config, "0016")
        assert _tables(scratch_database_url) == M5_P3_TABLES
    finally:
        engine.dispose()


def _check(conn: Any, name: str) -> str:
    return str(
        conn.execute(
            text("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = :n"),
            {"n": name},
        ).scalar_one()
    )


def test_0018_indexes_patients_by_number_and_allows_opt_out_replies(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0018")
    assert _tables(scratch_database_url) == M5_P4_TABLES  # no new table
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            indexes = {i["name"]: i for i in inspect(conn).get_indexes("patients")}
            assert indexes["ix_patients_phone_e164"]["column_names"] == ["phone_e164"]
            assert "OPT_OUT" in _check(conn, "ck_messages_source_type")
        command.downgrade(alembic_config, "0017")
        with engine.connect() as conn:
            names = {i["name"] for i in inspect(conn).get_indexes("patients")}
            assert "ix_patients_phone_e164" not in names
            assert "OPT_OUT" not in _check(conn, "ck_messages_source_type")
    finally:
        engine.dispose()


def _message_columns(conn: Any) -> set[str]:
    return {c["name"] for c in inspect(conn).get_columns("messages")}


def test_0019_keeps_costs_in_millipaise_with_the_monthly_index(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0019")
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            columns = _message_columns(conn)
            assert "cost_millipaise" in columns and "cost_paise" not in columns
            indexes = {i["name"]: i for i in inspect(conn).get_indexes("messages")}
            assert indexes["ix_messages_clinic_id_sent_at"]["column_names"] == [
                "clinic_id",
                "sent_at",
            ]
            assert ">= 0" in _check(conn, "ck_messages_cost_not_negative")
        command.downgrade(alembic_config, "0018")
        with engine.connect() as conn:
            columns = _message_columns(conn)
            assert "cost_paise" in columns and "cost_millipaise" not in columns
    finally:
        engine.dispose()


def test_0020_adds_patient_accounts_sessions_and_identities(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0020")
    assert _tables(scratch_database_url) == M6A_P3_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            indexes = {i["name"]: i for i in inspect(conn).get_indexes("patient_accounts")}
            assert indexes["uq_patient_accounts_password_email"]["unique"]
            identity_indexes = {
                i["name"]: i for i in inspect(conn).get_indexes("external_identities")
            }
            assert identity_indexes["uq_external_identities_staff_subject"]["unique"]
            assert identity_indexes["uq_external_identities_patient_subject"]["unique"]
            assert "'PATIENT'" in _check(conn, "ck_audit_events_actor_type")
        command.downgrade(alembic_config, "0019")
        assert _tables(scratch_database_url) == M5_P4_TABLES
        with engine.connect() as conn:
            assert "'PATIENT'" not in _check(conn, "ck_audit_events_actor_type")
    finally:
        engine.dispose()


def test_0021_adds_email_tokens_and_the_auth_email_system_kind(
    alembic_config: Config, scratch_database_url: str
) -> None:
    command.upgrade(alembic_config, "0021")
    assert _tables(scratch_database_url) == M6A_P4_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            assert "send_auth_email" in _check(conn, "ck_jobs_system_kind")
            assert "RESET_PASSWORD" in _check(conn, "ck_email_tokens_purpose")
        command.downgrade(alembic_config, "0020")
        assert _tables(scratch_database_url) == M6A_P3_TABLES
        with engine.connect() as conn:
            assert "send_auth_email" not in _check(conn, "ck_jobs_system_kind")
    finally:
        engine.dispose()


def test_models_match_migrations(alembic_config: Config, scratch_database_url: str) -> None:
    """Autogenerate finds nothing to change: models and hand-written migrations agree."""
    assert sorted(Base.metadata.tables) == [t for t in M8_TABLES if t != "alembic_version"]
    command.upgrade(alembic_config, "head")
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            context = MigrationContext.configure(conn, opts={"compare_type": True})
            assert compare_metadata(context, Base.metadata) == []
    finally:
        engine.dispose()


def test_0022_adds_the_index_for_a_doctors_patients(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M6a-P6 *My Patients*: an index only; no table changes."""
    command.upgrade(alembic_config, "0022")
    assert _tables(scratch_database_url) == M6A_P4_TABLES
    engine = create_engine(scratch_database_url)
    index = "SELECT count(*) FROM pg_indexes WHERE indexname = :name"
    try:
        with engine.connect() as conn:
            name = {"name": "ix_visits_clinic_id_doctor_id_started_at"}
            assert conn.execute(text(index), name).scalar_one() == 1
        command.downgrade(alembic_config, "0021")
        with engine.connect() as conn:
            assert conn.execute(text(index), name).scalar_one() == 0
    finally:
        engine.dispose()


def test_0023_adds_notifications_and_their_preferences(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M6a-P7 (ADR-0017): two tenant tables; a replayed event cannot add a second row."""
    command.upgrade(alembic_config, "0023")
    assert _tables(scratch_database_url) == M6A_P7_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            assert "staff.joined" in _check(conn, "ck_notifications_kind")
            assert "IN_APP" in _check(conn, "ck_notification_preferences_channel")
        command.downgrade(alembic_config, "0022")
        assert _tables(scratch_database_url) == M6A_P4_TABLES
    finally:
        engine.dispose()


def test_0024_adds_appointment_reminders_and_clinic_settings(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M6a-P8: no new table; reminders gain the appointment kind, clinics their settings."""
    command.upgrade(alembic_config, "0024")
    assert _tables(scratch_database_url) == M6A_P7_TABLES
    engine = create_engine(scratch_database_url)
    columns = (
        "SELECT column_name FROM information_schema.columns"
        " WHERE table_name = :t AND column_name = ANY(:c)"
    )
    try:
        with engine.connect() as conn:
            assert "APPOINTMENT" in _check(conn, "ck_reminders_kind")
            assert "schedule.bookings_to_move" in _check(conn, "ck_notifications_kind")
            found = conn.execute(
                text(columns),
                {"t": "clinics", "c": ["reminder_evening_before", "reminder_hours_before"]},
            ).all()
            assert len(found) == 2
        command.downgrade(alembic_config, "0023")
        with engine.connect() as conn:
            assert "APPOINTMENT" not in _check(conn, "ck_reminders_kind")
            assert "schedule.bookings_to_move" not in _check(conn, "ck_notifications_kind")
            assert (
                conn.execute(text(columns), {"t": "reminders", "c": ["appointment_id"]}).all() == []
            )
    finally:
        engine.dispose()


def test_0025_adds_patient_account_links_and_portal_invites(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M6b-P1: two tenant tables; one active link per record and per account in a clinic."""
    command.upgrade(alembic_config, "0025")
    assert _tables(scratch_database_url) == M6B_P1_TABLES
    engine = create_engine(scratch_database_url)
    index = "SELECT indexdef FROM pg_indexes WHERE indexname = :name"
    try:
        with engine.connect() as conn:
            for name in (
                "uq_patient_account_links_patient_active",
                "uq_patient_account_links_account_active",
                "uq_patient_portal_invites_patient_pending",
            ):
                definition = conn.execute(text(index), {"name": name}).scalar_one()
                assert "UNIQUE" in definition and "WHERE" in definition, name
            assert "RX_LINK" in _check(conn, "ck_patient_account_links_method")
        command.downgrade(alembic_config, "0024")
        assert _tables(scratch_database_url) == M6A_P7_TABLES
    finally:
        engine.dispose()


def test_0026_adds_the_portal_language_to_patient_accounts(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M6b-P2: no new table; ``patient_accounts.language`` (en or hi, default en)."""
    command.upgrade(alembic_config, "0026")
    assert _tables(scratch_database_url) == M6B_P1_TABLES
    engine = create_engine(scratch_database_url)
    columns = (
        "SELECT column_default FROM information_schema.columns"
        " WHERE table_name = 'patient_accounts' AND column_name = 'language'"
    )
    try:
        with engine.connect() as conn:
            assert "'en'" in str(conn.execute(text(columns)).scalar_one())
            assert "'hi'" in _check(conn, "ck_patient_accounts_language")
        command.downgrade(alembic_config, "0025")
        with engine.connect() as conn:
            assert conn.execute(text(columns)).all() == []
    finally:
        engine.dispose()


def test_0027_adds_the_medicine_plan(alembic_config: Config, scratch_database_url: str) -> None:
    """M6b-P3: any 0/1 pattern, duration kinds, start day, slot times and reminder choices.

    A row issued before 0027 keeps its null kind and start (issued rows are immutable), and every
    frequency the old list allowed is still allowed.
    """
    command.upgrade(alembic_config, "0027")
    assert _tables(scratch_database_url) == M6B_P3_TABLES
    engine = create_engine(scratch_database_url)
    column = (
        "SELECT count(*) FROM information_schema.columns WHERE table_name = :t AND column_name = :c"
    )
    try:
        with engine.connect() as conn:
            rule = _check(conn, "ck_prescription_items_frequency")
            assert "SOS" in rule and "[01]" in rule
            assert "UNTIL_REVIEW" in _check(conn, "ck_prescription_items_duration_kind")
            assert "05:00" in _check(conn, "ck_patient_accounts_slot_times_in_order")
            for table, name in (
                ("prescription_items", "duration_kind"),
                ("prescriptions", "starts_on"),
                ("patient_accounts", "night_time"),
            ):
                assert conn.execute(text(column), {"t": table, "c": name}).scalar_one() == 1
        command.downgrade(alembic_config, "0026")
        assert _tables(scratch_database_url) == M6B_P1_TABLES
        with engine.connect() as conn:
            assert "'1-1-1-1'" in _check(conn, "ck_prescription_items_frequency")
            assert (
                conn.execute(text(column), {"t": "prescriptions", "c": "starts_on"}).scalar_one()
                == 0
            )
    finally:
        engine.dispose()


def test_0028_adds_dose_records(alembic_config: Config, scratch_database_url: str) -> None:
    """M6b-P3b: one tenant table; one row per account, version, line, day and slot."""
    command.upgrade(alembic_config, "0028")
    assert _tables(scratch_database_url) == M6B_P3B_TABLES
    engine = create_engine(scratch_database_url)
    index = "SELECT indexdef FROM pg_indexes WHERE indexname = :name"
    try:
        with engine.connect() as conn:
            assert (
                "UNIQUE" in conn.execute(text(index), {"name": "uq_dose_records_dose"}).scalar_one()
            )
            assert "SKIPPED" in _check(conn, "ck_dose_records_state")
            assert conn.execute(text(index), {"name": "ix_dose_records_keep_until"}).scalar_one()
        command.downgrade(alembic_config, "0027")
        assert _tables(scratch_database_url) == M6B_P3_TABLES
    finally:
        engine.dispose()


def test_0029_adds_booking_requests_and_the_clinic_settings(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M6b-P4: one tenant table; one open request per account and session, none per slot."""
    command.upgrade(alembic_config, "0029")
    assert _tables(scratch_database_url) == M6B_P4_TABLES
    engine = create_engine(scratch_database_url)
    index = "SELECT indexdef FROM pg_indexes WHERE indexname = :name"
    try:
        with engine.connect() as conn:
            definition = conn.execute(
                text(index), {"name": "uq_booking_requests_account_session_pending"}
            ).scalar_one()
            assert "UNIQUE" in definition and "PENDING" in definition
            slot_indexes = conn.execute(
                text("SELECT indexdef FROM pg_indexes WHERE tablename = 'booking_requests'")
            ).scalars()
            assert not [d for d in slot_indexes if "UNIQUE" in d and "slot_start" in d]
            assert "booking.requested" in _check(conn, "ck_notifications_kind")
            assert "480" in _check(conn, "ck_clinics_request_hold_minutes_range")
        command.downgrade(alembic_config, "0028")
        assert _tables(scratch_database_url) == M6B_P3B_TABLES
        with engine.connect() as conn:
            assert "booking.requested" not in _check(conn, "ck_notifications_kind")
    finally:
        engine.dispose()


def test_0030_answers_booking_requests_and_downgrades(
    scratch_database_url: str, alembic_config: Config
) -> None:
    """M6b-P5 (R51): the answer columns and CHECKs, both open states in the unique index, the
    BOOKING link method and the expiry sweep kind; the downgrade restores 0029."""
    command.upgrade(alembic_config, "0030")
    assert _tables(scratch_database_url) == M6B_P4_TABLES
    engine = create_engine(scratch_database_url)
    try:
        columns = {c["name"] for c in inspect(engine).get_columns("booking_requests")}
        assert {
            "patient_id",
            "appointment_id",
            "answered_at",
            "answered_by",
            "decided_at",
            "decided_by_type",
            "decline_reason",
            "decline_note",
            "original_session_id",
            "original_slot_start",
        } <= columns
        with engine.connect() as conn:
            index = conn.execute(
                text(
                    "SELECT indexdef FROM pg_indexes"
                    " WHERE indexname = 'uq_booking_requests_account_session_pending'"
                )
            ).scalar_one()
            checks = dict(
                conn.execute(
                    text(
                        "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint"
                        " WHERE conname IN ('ck_patient_account_links_method',"
                        " 'ck_jobs_system_kind', 'ck_booking_requests_status')"
                    )
                ).all()
            )
        assert "PROPOSED" in index
        assert "BOOKING" in checks["ck_patient_account_links_method"]
        assert "schedule_request_expiry" in checks["ck_jobs_system_kind"]
        assert "EXPIRED" in checks["ck_booking_requests_status"]
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0029")
    engine = create_engine(scratch_database_url)
    try:
        columns = {c["name"] for c in inspect(engine).get_columns("booking_requests")}
        assert "decided_at" not in columns
    finally:
        engine.dispose()


def test_0031_adds_patient_notifications_and_downgrades(
    scratch_database_url: str, alembic_config: Config
) -> None:
    """M6b-P6 (R58, R73): one row per notice, unique per account and event; preferences per
    account; the medicine sweep's system kind. The downgrade restores 0030."""
    command.upgrade(alembic_config, "0031")
    assert _tables(scratch_database_url) == M6B_P6_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            unique = conn.execute(
                text(
                    "SELECT pg_get_constraintdef(oid) FROM pg_constraint"
                    " WHERE conname = 'uq_patient_notifications_account_id_event_key'"
                )
            ).scalar_one()
            jobs = conn.execute(
                text(
                    "SELECT pg_get_constraintdef(oid) FROM pg_constraint"
                    " WHERE conname = 'ck_jobs_system_kind'"
                )
            ).scalar_one()
        assert "account_id, event_key" in unique
        assert "schedule_medicine_due" in jobs
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0030")
    assert _tables(scratch_database_url) == M6B_P4_TABLES


def test_0032_adds_clinic_applications_and_downgrades(
    scratch_database_url: str, alembic_config: Config
) -> None:
    """M6c-P1 (clinic-onboarding R9, R17, R20; ADR-0020): two platform tables with no clinic, the
    reference sequence, the APPLICANT actor and the two system kinds. Downgrade restores 0031."""
    command.upgrade(alembic_config, "0032")
    assert _tables(scratch_database_url) == M6C_P1_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            columns = {c["name"] for c in inspect(conn).get_columns("clinic_applications")}
            definitions = {
                name: conn.execute(
                    text("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = :n"),
                    {"n": name},
                ).scalar_one()
                for name in ("ck_jobs_system_kind", "ck_audit_events_actor_type")
            }
            first = conn.execute(text("SELECT nextval('clinic_application_reference_seq')"))
            assert first.scalar_one() == 1
        assert "clinic_id" not in columns
        assert "send_application_email" in definitions["ck_jobs_system_kind"]
        assert "purge_applications" in definitions["ck_jobs_system_kind"]
        assert "APPLICANT" in definitions["ck_audit_events_actor_type"]
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0031")
    assert _tables(scratch_database_url) == M6B_P6_TABLES


def test_0033_adds_ops_roles_and_review_and_downgrades(
    scratch_database_url: str, alembic_config: Config
) -> None:
    """M6c-P2 (clinic-onboarding R24-R40): ops users created before 0033 get both ops roles,
    applications gain the review columns and the checks table. Downgrade restores 0032."""
    command.upgrade(alembic_config, "0032")
    engine = create_engine(scratch_database_url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO users (id, email, full_name, is_platform_ops, status, created_at,"
                    " updated_at) VALUES (gen_random_uuid(), 'ops@example.test', 'Ops', true,"
                    " 'ACTIVE', now(), now())"
                )
            )
        command.upgrade(alembic_config, "0033")
        assert _tables(scratch_database_url) == M6C_P2_TABLES
        with engine.connect() as conn:
            roles = conn.execute(text("SELECT ops_roles FROM users")).scalar_one()
            columns = {c["name"] for c in inspect(conn).get_columns("clinic_applications")}
        assert sorted(roles) == ["OPS_ADMIN", "OPS_REVIEWER"]
        assert {"taken_by", "decided_by", "decision_reason"} <= columns
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0032")
    assert _tables(scratch_database_url) == M6C_P1_TABLES


def test_0035_adds_pg_trgm_and_downgrades(
    scratch_database_url: str, alembic_config: Config
) -> None:
    """M6c-P6 (ADR-0021): the trigram extension for directory search. Downgrade drops it."""
    command.upgrade(alembic_config, "0035")
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            assert (
                conn.execute(text("SELECT word_similarity('alpha', 'alpha clinic')")).scalar_one()
                == 1
            )
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0034")
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            installed = conn.execute(
                text("SELECT count(*) FROM pg_extension WHERE extname = 'pg_trgm'")
            ).scalar_one()
        assert installed == 0
    finally:
        engine.dispose()


def test_0034_adds_verification_listing_and_profiles_and_downgrades(
    scratch_database_url: str, alembic_config: Config
) -> None:
    """M6c-P3-P5 (clinic-onboarding R41-R58): verification on clinics and doctors, the listing
    (only when verified), doctor visibility and profile fields, and the CLINIC_UNAVAILABLE decline
    reason. Downgrade restores 0033."""
    command.upgrade(alembic_config, "0034")
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            clinic = {c["name"] for c in inspect(conn).get_columns("clinics")}
            doctor = {c["name"] for c in inspect(conn).get_columns("doctors")}
            listed = conn.execute(
                text("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = :n"),
                {"n": "ck_clinics_listed_verified"},
            ).scalar_one()
            reasons = conn.execute(
                text("SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = :n"),
                {"n": "ck_booking_requests_decline_reason"},
            ).scalar_one()
        assert {"verified_at", "verification_source", "listed", "search_indexing"} <= clinic
        assert {"verified_at", "visible", "languages", "fee_paise"} <= doctor
        assert "verified_at IS NOT NULL" in listed
        assert "CLINIC_UNAVAILABLE" in reasons
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0033")
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            clinic = {c["name"] for c in inspect(conn).get_columns("clinics")}
        assert "listed" not in clinic
    finally:
        engine.dispose()


def test_0036_adds_the_fee_schedule_and_downgrades(
    scratch_database_url: str, alembic_config: Config
) -> None:
    """M6d-P1 (billing R1, R2; D8): two tenant tables; every clinic gets Consultation and
    Follow-up; a doctor's M6c public fee becomes their own consultation price and is shown.
    Downgrade restores 0035."""
    command.upgrade(alembic_config, "0035")
    engine = create_engine(scratch_database_url)
    try:
        with engine.begin() as conn:
            clinic = conn.execute(
                text(
                    "INSERT INTO clinics (id, name, slug, timezone, status, specialties,"
                    " patient_code_prefix, created_at, updated_at) VALUES (gen_random_uuid(),"
                    " 'Sample Clinic', 'fee-clinic', 'Asia/Kolkata', 'ACTIVE', '{}', 'SC',"
                    " now(), now()) RETURNING id"
                )
            ).scalar_one()
            conn.execute(
                text(
                    "INSERT INTO doctors (id, clinic_id, display_name, qualification,"
                    " registration_number, registration_council, is_active, fee_paise,"
                    " created_at, updated_at) VALUES (gen_random_uuid(), :c, 'Dr. Sample',"
                    " 'MBBS', 'R-1', 'Sample Council', true, 40000, now(), now())"
                ),
                {"c": clinic},
            )
        command.upgrade(alembic_config, "0036")
        assert _tables(scratch_database_url) == M6D_P1_TABLES
        with engine.connect() as conn:
            services = conn.execute(
                text("SELECT name, kind FROM clinic_services ORDER BY position")
            ).all()
            price = conn.execute(text("SELECT price_paise FROM doctor_service_prices")).one()
            shown = conn.execute(text("SELECT show_fee FROM doctors")).scalar_one()
        assert [tuple(s) for s in services] == [
            ("Consultation", "CONSULTATION"),
            ("Follow-up", "FOLLOW_UP"),
        ]
        assert price.price_paise == 40000 and shown is True
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0035")
    assert _tables(scratch_database_url) == M6C_P2_TABLES


def test_0037_adds_bills_and_downgrades(scratch_database_url: str, alembic_config: Config) -> None:
    """M6d-P2 (billing R13-R30): bills and their lines; downgrade restores 0036."""
    command.upgrade(alembic_config, "0037")
    assert _tables(scratch_database_url) == M6D_P2_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            assert "credits_line_id" in {c["name"] for c in inspect(conn).get_columns("bill_lines")}
        command.downgrade(alembic_config, "0036")
        assert _tables(scratch_database_url) == M6D_P1_TABLES
    finally:
        engine.dispose()


def test_0038_adds_payments_and_downgrades(
    scratch_database_url: str, alembic_config: Config
) -> None:
    """M6d-P3 (billing R31-R42): payments and refunds; downgrade restores 0037."""
    command.upgrade(alembic_config, "0038")
    assert _tables(scratch_database_url) == M6D_P3_TABLES
    command.downgrade(alembic_config, "0037")
    assert _tables(scratch_database_url) == M6D_P2_TABLES


def test_0039_receipt_links_and_downgrades(
    scratch_database_url: str, alembic_config: Config
) -> None:
    """M6d-P4 (billing R48): patient links name a bill for a receipt; downgrade restores 0038."""
    command.upgrade(alembic_config, "0039")
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            columns = {c["name"]: c for c in inspect(conn).get_columns("patient_links")}
            assert columns["prescription_id"]["nullable"] and "bill_id" in columns
            assert "RECEIPT" in _check(conn, "ck_patient_links_purpose")
        command.downgrade(alembic_config, "0038")
        with engine.connect() as conn:
            columns = {c["name"]: c for c in inspect(conn).get_columns("patient_links")}
            assert not columns["prescription_id"]["nullable"] and "bill_id" not in columns
    finally:
        engine.dispose()


def test_0040_visit_attachments_round_trip(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M6d-P6 (visit-attachments R1-R10): reports on visits; downgrade restores 0039."""
    command.upgrade(alembic_config, "0040")
    assert _tables(scratch_database_url) == M6D_P6_TABLES
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            assert "image/png" in _check(conn, "ck_visit_attachments_content_type")
            assert "10485760" in _check(conn, "ck_visit_attachments_size_bytes_range")
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0039")
    assert _tables(scratch_database_url) == M6D_P3_TABLES


def test_0041_clinic_subscriptions_backfill_plus_and_round_trip(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M6d-P7 (plans R2): every existing clinic gets Plus with no trial; downgrade restores 0040."""
    command.upgrade(alembic_config, "0040")
    engine = create_engine(scratch_database_url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO clinics (id, name, slug, timezone, status, specialties,"
                    " patient_code_prefix, next_patient_seq, created_at, updated_at)"
                    " VALUES (gen_random_uuid(), 'Old Sample Clinic', 'old-sample-clinic',"
                    " 'Asia/Kolkata', 'ACTIVE', '{}', 'OSC', 1, now(), now())"
                )
            )
        command.upgrade(alembic_config, "0041")
        assert _tables(scratch_database_url) == M6D_P7_TABLES
        with engine.connect() as conn:
            rows = conn.execute(
                text("SELECT plan, has_trial, trial_started_at FROM clinic_subscriptions")
            ).all()
        assert [tuple(r) for r in rows] == [("PLUS", False, None)]
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0040")
    assert _tables(scratch_database_url) == M6D_P6_TABLES


def test_0042_prescription_uploads_checks_and_round_trip(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M7b-P6 (prescription-uploads §3): the table, its state CHECKs and the two system kinds."""
    command.upgrade(alembic_config, "0042")
    assert _tables(scratch_database_url) == M7B_TABLES
    insert = text(
        "INSERT INTO prescription_uploads (id, account_id, source, state, content_type,"
        " size_bytes, sha256, quarantine_key, created_at, updated_at)"
        " VALUES (gen_random_uuid(), :account, 'FILE', :state, 'application/pdf', 10, 'x',"
        " :key, now(), now())"
    )
    engine = create_engine(scratch_database_url)
    try:
        with engine.begin() as conn:
            account = conn.execute(
                text(
                    "INSERT INTO patient_accounts (id, full_name, email, sign_in_method, status,"
                    " created_at, updated_at) VALUES (gen_random_uuid(), 'Sample Person',"
                    " 'person@example.test', 'GOOGLE', 'ACTIVE', now(), now()) RETURNING id"
                )
            ).scalar_one()
            conn.execute(insert, {"account": account, "state": "QUARANTINED", "key": "k1"})
        # A file key outside the checking states; a verified row without its fields.
        for state, key in (("REJECTED", "k2"), ("VERIFIED", None)):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(insert, {"account": account, "state": state, "key": key})
        # The upload jobs belong to no clinic (ck_jobs_system_kind).
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO jobs (id, kind, state, payload, run_at, max_attempts,"
                    " created_at, updated_at) VALUES (gen_random_uuid(),"
                    " 'process_prescription_upload', 'queued', '{}', now(), 4, now(), now())"
                )
            )
            conn.execute(text("DELETE FROM jobs"))
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0041")
    assert _tables(scratch_database_url) == M6D_P7_TABLES


def test_0043_push_subscriptions_one_owner_and_the_push_channel_round_trip(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M7e-E2 (web-push §3): one owner per device, one row per endpoint, PUSH preferences."""
    command.upgrade(alembic_config, "0043")
    assert _tables(scratch_database_url) == M7E_TABLES
    insert = text(
        "INSERT INTO push_subscriptions (id, account_id, user_id, endpoint_digest,"
        " endpoint_encrypted, p256dh_encrypted, auth_encrypted, label, created_at, updated_at)"
        " VALUES (gen_random_uuid(), :account, :user, :digest, 'e', 'p', 'a', 'Chrome', now(),"
        " now())"
    )
    engine = create_engine(scratch_database_url)
    try:
        with engine.begin() as conn:
            account = conn.execute(
                text(
                    "INSERT INTO patient_accounts (id, full_name, email, sign_in_method, status,"
                    " created_at, updated_at) VALUES (gen_random_uuid(), 'Sample Person',"
                    " 'push.person@example.test', 'GOOGLE', 'ACTIVE', now(), now()) RETURNING id"
                )
            ).scalar_one()
            conn.execute(insert, {"account": account, "user": None, "digest": "a" * 64})
            conn.execute(
                text(
                    "INSERT INTO patient_notification_preferences (id, account_id, kind, channel,"
                    " enabled, created_at, updated_at) VALUES (gen_random_uuid(), :account,"
                    " 'medicine.due', 'PUSH', false, now(), now())"
                ),
                {"account": account},
            )
        # No owner, the same endpoint twice, a digest that is not SHA-256 hex.
        for account_id, digest in ((None, "b" * 64), (account, "a" * 64), (account, "XYZ")):
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(insert, {"account": account_id, "user": None, "digest": digest})
        # Deleting the account deletes its devices.
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM patient_notification_preferences"))
            conn.execute(text("DELETE FROM patient_accounts WHERE id = :a"), {"a": account})
            assert conn.execute(text("SELECT count(*) FROM push_subscriptions")).scalar_one() == 0
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0042")
    assert _tables(scratch_database_url) == M7B_TABLES


def test_0044_reminder_kinds_and_sent_in_app_round_trip(
    alembic_config: Config, scratch_database_url: str
) -> None:
    """M7e-E4 (web-push R40-R46): the two reminder notice kinds and ``SENT_IN_APP``."""
    command.upgrade(alembic_config, "0044")
    pref = text(
        "INSERT INTO patient_notification_preferences (id, account_id, kind, channel, enabled,"
        " created_at, updated_at) VALUES (gen_random_uuid(), :account, :kind, 'PUSH', false,"
        " now(), now())"
    )
    engine = create_engine(scratch_database_url)
    try:
        with engine.begin() as conn:
            account = conn.execute(
                text(
                    "INSERT INTO patient_accounts (id, full_name, email, sign_in_method, status,"
                    " created_at, updated_at) VALUES (gen_random_uuid(), 'Sample Person',"
                    " 'reminded.person@example.test', 'GOOGLE', 'ACTIVE', now(), now())"
                    " RETURNING id"
                )
            ).scalar_one()
            for kind in ("appointment.reminder", "follow_up.due"):
                conn.execute(pref, {"account": account, "kind": kind})
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(pref, {"account": account, "kind": "reminder.other"})
        with engine.connect() as conn:
            status = conn.execute(
                text(
                    "SELECT pg_get_constraintdef(oid) FROM pg_constraint"
                    " WHERE conname = 'ck_reminders_status'"
                )
            ).scalar_one()
        assert "SENT_IN_APP" in status
    finally:
        engine.dispose()
    command.downgrade(alembic_config, "0043")
    engine = create_engine(scratch_database_url)
    try:
        with engine.connect() as conn:
            left = conn.execute(
                text("SELECT count(*) FROM patient_notification_preferences")
            ).scalar_one()
            status = conn.execute(
                text(
                    "SELECT pg_get_constraintdef(oid) FROM pg_constraint"
                    " WHERE conname = 'ck_reminders_status'"
                )
            ).scalar_one()
        assert left == 0 and "SENT_IN_APP" not in status
    finally:
        engine.dispose()

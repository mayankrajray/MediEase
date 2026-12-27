"""the month-end invoice sweep is a system job (M8-P5)

Rule 2 of docs/milestones/M8-multi-clinic-whatsapp.md §P5. Expand-only.

- ``ck_jobs_system_kind`` gains ``schedule_invoice_drafts``: the hourly sweep belongs to no clinic.
  It enqueues one ``draft_invoice`` job per active clinic, a clinic kind, which needs no change.

Downgrade deletes any sweep jobs first, so the narrower check holds.

Revision ID: 0046
Revises: 0045
Create Date: 2026-12-27
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0046"
down_revision: str | None = "0045"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_SYSTEM_BEFORE = (
    "'process_prescription_upload', 'process_webhook_event', 'purge_applications',"
    " 'purge_expired_auth_and_links', 'purge_prescription_uploads', 'reconcile_messages',"
    " 'schedule_medicine_due', 'schedule_no_shows', 'schedule_request_expiry',"
    " 'send_application_email', 'send_auth_email'"
)
_SYSTEM_AFTER = (
    "'process_prescription_upload', 'process_webhook_event', 'purge_applications',"
    " 'purge_expired_auth_and_links', 'purge_prescription_uploads', 'reconcile_messages',"
    " 'schedule_invoice_drafts', 'schedule_medicine_due', 'schedule_no_shows',"
    " 'schedule_request_expiry', 'send_application_email', 'send_auth_email'"
)


def _system_kinds(kinds: str) -> None:
    op.drop_constraint(op.f("ck_jobs_system_kind"), "jobs", type_="check")
    op.create_check_constraint(
        op.f("ck_jobs_system_kind"), "jobs", f"(clinic_id IS NULL) = (kind IN ({kinds}))"
    )


def upgrade() -> None:
    _system_kinds(_SYSTEM_AFTER)


def downgrade() -> None:
    op.execute("DELETE FROM jobs WHERE kind = 'schedule_invoice_drafts'")
    _system_kinds(_SYSTEM_BEFORE)

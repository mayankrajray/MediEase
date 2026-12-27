"""owners are told in the app when MediEase issues an invoice (M8-P5)

Rule 4 of docs/milestones/M8-multi-clinic-whatsapp.md §P5; M8 Q8. Expand-only.

- ``notifications`` and ``notification_preferences``: the kind ``invoice.issued``.

Downgrade deletes that kind's rows first, so the narrower checks hold.

Revision ID: 0047
Revises: 0046
Create Date: 2026-12-27
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0047"
down_revision: str | None = "0046"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_KINDS = (
    "'appointment.booked', 'appointment.rescheduled', 'appointment.cancelled',"
    " 'appointment.arrived', 'message.failed', 'staff.joined', 'schedule.bookings_to_move',"
    " 'booking.requested'"
)
_NEW_KINDS = _OLD_KINDS + ", 'invoice.issued'"


def _notification_kinds(kinds: str) -> None:
    for table in ("notifications", "notification_preferences"):
        name = op.f(f"ck_{table}_kind")
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, f"kind IN ({kinds})")


def upgrade() -> None:
    _notification_kinds(_NEW_KINDS)


def downgrade() -> None:
    op.execute("DELETE FROM notifications WHERE kind = 'invoice.issued'")
    op.execute("DELETE FROM notification_preferences WHERE kind = 'invoice.issued'")
    _notification_kinds(_OLD_KINDS)

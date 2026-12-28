"""A clinic's own WhatsApp number (M8-P1; ports/whatsapp.py).

``SqlAlchemyWhatsAppConnectionRepository`` is tenant-scoped like every clinic table.
``SqlAlchemyWhatsAppConnectionLookup`` is the reviewed cross-clinic read the webhook needs: for
the phone number IDs a body names, the open connections' encrypted app secrets, and whether a
number is already in use.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from mediease_api.adapters.db.models.whatsapp import WhatsAppConnectionRow
from mediease_api.adapters.db.tenancy import TenantScopedRepository
from mediease_api.domain.messaging.connection import (
    OPEN_STATUSES,
    ConnectionStatus,
    WhatsAppConnection,
)
from mediease_api.domain.shared.errors import NotFound
from mediease_api.ports.whatsapp import ConnectionSecret

_OPEN = [s.value for s in OPEN_STATUSES]


def _aware(value: datetime | None) -> datetime | None:
    return value.astimezone(UTC) if value is not None else None


def _connection(row: WhatsAppConnectionRow) -> WhatsAppConnection:
    return WhatsAppConnection(
        id=row.id,
        clinic_id=row.clinic_id,
        status=ConnectionStatus(row.status),
        phone_number_id=row.phone_number_id,
        waba_id=row.waba_id,
        display_phone=row.display_phone,
        verified_name=row.verified_name,
        quality_rating=row.quality_rating,
        token_encrypted=row.token_encrypted,
        app_secret_encrypted=row.app_secret_encrypted,
        connected_by=row.connected_by,
        connected_at=row.connected_at.astimezone(UTC),
        created_at=row.created_at.astimezone(UTC),
        updated_at=row.updated_at.astimezone(UTC),
        error_code=row.error_code,
        error_at=_aware(row.error_at),
        disconnected_by=row.disconnected_by,
        disconnected_at=_aware(row.disconnected_at),
    )


def _write(row: WhatsAppConnectionRow, c: WhatsAppConnection) -> None:
    row.status = c.status.value
    row.error_code = c.error_code
    row.error_at = c.error_at
    row.disconnected_by = c.disconnected_by
    row.disconnected_at = c.disconnected_at
    row.updated_at = c.updated_at


class SqlAlchemyWhatsAppConnectionRepository(TenantScopedRepository[WhatsAppConnectionRow]):
    model = WhatsAppConnectionRow
    entity_name = "whatsapp_connection"

    def add(self, connection: WhatsAppConnection) -> None:
        self._check_owned(connection.clinic_id)
        row = WhatsAppConnectionRow(
            id=connection.id,
            clinic_id=connection.clinic_id,
            phone_number_id=connection.phone_number_id,
            waba_id=connection.waba_id,
            display_phone=connection.display_phone,
            verified_name=connection.verified_name,
            quality_rating=connection.quality_rating,
            token_encrypted=connection.token_encrypted,
            app_secret_encrypted=connection.app_secret_encrypted,
            connected_by=connection.connected_by,
            connected_at=connection.connected_at,
            created_at=connection.created_at,
        )
        _write(row, connection)
        self._session.add(row)
        self._session.flush()

    def update(self, connection: WhatsAppConnection) -> None:
        self._check_owned(connection.clinic_id)
        row = self._get_row(connection.id)
        if row is None:
            raise NotFound(self.entity_name)
        _write(row, connection)
        self._session.flush()

    def current(self, *, for_update: bool = False) -> WhatsAppConnection | None:
        query = self._scoped_select().where(WhatsAppConnectionRow.status.in_(_OPEN))
        if for_update:
            query = query.with_for_update().execution_options(populate_existing=True)
        row = self._session.scalars(query).one_or_none()
        return _connection(row) if row else None

    def get(self, connection_id: UUID) -> WhatsAppConnection | None:
        row = self._get_row(connection_id)
        return _connection(row) if row else None


class SqlAlchemyWhatsAppConnectionLookup:
    """Reviewed cross-clinic read (ports/whatsapp.py ``WhatsAppConnectionLookup``)."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def secrets_for(self, phone_number_ids: Sequence[str]) -> Sequence[ConnectionSecret]:
        if not phone_number_ids:
            return []
        query = select(
            WhatsAppConnectionRow.clinic_id,
            WhatsAppConnectionRow.id,
            WhatsAppConnectionRow.app_secret_encrypted,
        ).where(
            WhatsAppConnectionRow.phone_number_id.in_(list(phone_number_ids)),
            WhatsAppConnectionRow.status.in_(_OPEN),
        )
        return [ConnectionSecret(c, i, s) for c, i, s in self._session.execute(query)]

    def number_in_use(self, phone_number_id: str) -> UUID | None:
        query = select(WhatsAppConnectionRow.clinic_id).where(
            WhatsAppConnectionRow.phone_number_id == phone_number_id,
            WhatsAppConnectionRow.status.in_(_OPEN),
        )
        return self._session.scalars(query).one_or_none()

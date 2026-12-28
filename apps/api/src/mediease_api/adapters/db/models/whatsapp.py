"""A clinic's own WhatsApp number (M8-P1, migration 0049, docs/DATA_MODEL.md "M8 — WhatsApp").

Tenant rows, read through ``SqlAlchemyWhatsAppConnectionRepository``. The token and the app secret
are Fernet ciphertexts (``WHATSAPP_TOKEN_KEYS``); the keys are never in the database. One open
connection per clinic, and an open number belongs to one clinic; a disconnected row is history.
"""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from mediease_api.adapters.db.models.base import Base, TenantOwned, Timestamps, enum_check
from mediease_api.domain.messaging.connection import ConnectionStatus

_OPEN = text("status <> 'DISCONNECTED'")


class WhatsAppConnectionRow(TenantOwned, Timestamps, Base):
    __tablename__ = "whatsapp_connections"
    __table_args__ = (
        enum_check("status", ConnectionStatus),
        CheckConstraint("phone_number_id ~ '^[0-9]{5,30}$'", name="phone_number_id_format"),
        CheckConstraint("waba_id ~ '^[0-9]{5,30}$'", name="waba_id_format"),
        CheckConstraint(
            # An error stays on record once the connection is disconnected.
            "(error_at IS NULL) = (error_code IS NULL)"
            " AND (status <> 'ERROR' OR error_at IS NOT NULL)"
            " AND (status <> 'ACTIVE' OR error_at IS NULL)",
            name="error_shape",
        ),
        CheckConstraint(
            "(status = 'DISCONNECTED') = (disconnected_at IS NOT NULL)"
            " AND (disconnected_at IS NULL) = (disconnected_by IS NULL)",
            name="disconnected_shape",
        ),
        Index(
            "uq_whatsapp_connections_clinic_id_open",
            "clinic_id",
            unique=True,
            postgresql_where=_OPEN,
        ),
        Index(
            "uq_whatsapp_connections_phone_number_id_open",
            "phone_number_id",
            unique=True,
            postgresql_where=_OPEN,
        ),
    )

    status: Mapped[str] = mapped_column(Text)
    phone_number_id: Mapped[str] = mapped_column(Text)
    waba_id: Mapped[str] = mapped_column(Text)
    display_phone: Mapped[str] = mapped_column(Text)
    verified_name: Mapped[str] = mapped_column(Text)
    quality_rating: Mapped[str] = mapped_column(Text)
    token_encrypted: Mapped[str] = mapped_column(Text)
    app_secret_encrypted: Mapped[str] = mapped_column(Text)
    connected_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    connected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    error_code: Mapped[str | None] = mapped_column(Text)
    error_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    disconnected_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    disconnected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

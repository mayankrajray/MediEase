"""The usage ledger write (M8-P5 rule 1; FR-BIL-WA-02).

Called in the transaction that settled a message's cost: the status webhook for WhatsApp, the
send for SMS. A cost above zero writes one ledger row at that day's markup, in the month (the
clinic's zone) when it is written. Anything else writes nothing: an unknown cost, a free message,
a console one, and (M8-P1, Q-P1-1) one sent from the clinic's own WhatsApp number, which Meta
bills to the clinic directly.
"""

from __future__ import annotations

from datetime import datetime

import structlog

from mediease_api.domain.invoicing.usage import UsageEntry, billing_period
from mediease_api.domain.messaging.message import Channel, Message
from mediease_api.domain.messaging.pricing import SMS_CATEGORY
from mediease_api.domain.shared.time import local_date
from mediease_api.ports.ids import IdPort
from mediease_api.ports.unit_of_work import TenantRepositories, UnitOfWork

logger = structlog.get_logger(__name__)

_BILLED = (Channel.WHATSAPP, Channel.SMS)


def record_usage(
    uow: UnitOfWork,
    tenant: TenantRepositories,
    message: Message,
    *,
    units: int,
    ids: IdPort,
    now: datetime,
) -> bool:
    """Write the message's ledger row if it is billed; True if one was written."""
    cost = message.cost_millipaise
    if cost is None or cost <= 0 or message.channel not in _BILLED:
        return False
    if message.connection_id is not None:
        return False
    clinic = uow.clinics.get(tenant.clinic_id)
    if clinic is None:  # pragma: no cover - a message's clinic always exists
        return False
    category = SMS_CATEGORY if message.channel is Channel.SMS else message.pricing_category
    markup = uow.rates.book().markup_basis_points(local_date(now, clinic.timezone))
    tenant.usage.add(
        UsageEntry(
            id=ids.new_id(),
            clinic_id=tenant.clinic_id,
            message_id=message.id,
            channel=message.channel,
            category=category or "unknown",
            units=max(units, 1),
            cost_millipaise=cost,
            markup_basis_points=markup,
            billing_period=billing_period(now, clinic.timezone),
            recorded_at=now,
        )
    )
    logger.info(
        "usage.recorded",
        clinic_id=str(tenant.clinic_id),
        message_id=str(message.id),
        channel=message.channel.value,
    )
    return True

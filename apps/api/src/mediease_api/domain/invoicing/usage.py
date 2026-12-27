"""The messaging usage ledger (M8-P5 rule 1; FR-BIL-WA-02).

One entry per message whose cost settled above zero, written in the transaction that settled it,
at that day's markup. The ledger is append-only (database triggers, as ``audit_events``). An
entry's billing period is the month, in the clinic's zone, when it was written, so a month never
gains entries after it ends.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from uuid import UUID
from zoneinfo import ZoneInfo

from mediease_api.domain.messaging.message import Channel
from mediease_api.domain.shared.errors import InvalidValue
from mediease_api.domain.shared.time import require_utc


def billing_period(instant: datetime, timezone: str) -> str:
    """``YYYY-MM``: the month that contains ``instant`` in an IANA zone."""
    local = require_utc(instant, "instant").astimezone(ZoneInfo(timezone))
    return f"{local.year:04d}-{local.month:02d}"


def period_bounds(period: str) -> tuple[date, date]:
    """The first day of ``period`` and the first day of the month after it."""
    try:
        year, month = (int(part) for part in period.split("-"))
        first = date(year, month, 1)
    except ValueError:
        raise InvalidValue("period", "must be YYYY-MM") from None
    if len(period) != 7:
        raise InvalidValue("period", "must be YYYY-MM")
    after = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
    return first, after


def previous_period(period: str) -> str:
    first, _ = period_bounds(period)
    year, month = (first.year - 1, 12) if first.month == 1 else (first.year, first.month - 1)
    return f"{year:04d}-{month:02d}"


@dataclass(frozen=True, slots=True)
class UsageEntry:
    id: UUID
    clinic_id: UUID
    message_id: UUID
    channel: Channel
    category: str
    units: int
    cost_millipaise: int
    markup_basis_points: int
    billing_period: str
    recorded_at: datetime

    def __post_init__(self) -> None:
        if self.channel is Channel.CONSOLE:
            raise InvalidValue("channel", "a console message is never billed")
        if self.cost_millipaise <= 0:
            raise InvalidValue("cost_millipaise", "must be above zero")
        if self.units < 1:
            raise InvalidValue("units", "must be at least 1")
        period_bounds(self.billing_period)
        require_utc(self.recorded_at, "recorded_at")

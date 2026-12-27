"""What a clinic's month comes to (M8-P5 rule 2; Q6, Q-P5-1, Q-P5-3, Q-P5-4).

A pure function of the clinic's subscription, the rates and its month of ledger rows:

- **Subscription:** the plan's price on the month's last day, for the whole month (Q-P5-1). If
  the trial ended in the month, charged by days from the day it ended (Q6: 18 days of a 31-day
  month is 18/31 of the price). A month wholly inside the trial, or before a trial has started,
  has no subscription line.
- **Usage:** the month's ledger rows from the trial's end on (usage during the trial is free,
  Q-P5-3), WhatsApp and SMS each on their own line at cost (Q-P5-4), then the markup on them.
- Each line is rounded half up to the paisa once; a line that comes to nothing is left out.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from mediease_api.domain.invoicing.invoice import InvoiceLine, LineKind
from mediease_api.domain.invoicing.rates import FULL_BASIS_POINTS, RateBook
from mediease_api.domain.invoicing.usage import UsageEntry, period_bounds
from mediease_api.domain.messaging.message import Channel
from mediease_api.domain.shared.time import local_date, local_day_start
from mediease_api.domain.subscriptions.subscription import PLAN_NAMES, Subscription

MILLIPAISE_PER_PAISA = 1_000


def _round_div(numerator: int, denominator: int) -> int:
    """``numerator / denominator`` rounded half up (both non-negative)."""
    return (2 * numerator + denominator) // (2 * denominator)


def month_name(period: str) -> str:
    first, _ = period_bounds(period)
    return first.strftime("%B %Y")


@dataclass(frozen=True, slots=True)
class MonthWindow:
    """The clinic-local month as instants, and from when it is billed."""

    start: datetime
    end: datetime
    days: int
    billed_from: datetime | None  # None: nothing in the month is billed
    billed_days: int


def month_window(subscription: Subscription, period: str, timezone: str) -> MonthWindow:
    first, after = period_bounds(period)
    start, end = local_day_start(first, timezone), local_day_start(after, timezone)
    days = (after - first).days
    trial_end = subscription.trial_ends_at
    if subscription.has_trial and trial_end is None:
        # The trial has not started (the clinic was never active): nothing is owed yet.
        return MonthWindow(start, end, days, None, 0)
    if trial_end is None or trial_end <= start:
        return MonthWindow(start, end, days, start, days)
    if trial_end >= end:
        return MonthWindow(start, end, days, None, 0)
    ended_on: date = local_date(trial_end, timezone)
    return MonthWindow(start, end, days, trial_end, days - (ended_on.day - 1))


def build_lines(
    *,
    subscription: Subscription,
    period: str,
    timezone: str,
    rates: RateBook,
    usage: Sequence[UsageEntry],
) -> tuple[InvoiceLine, ...]:
    window = month_window(subscription, period, timezone)
    if window.billed_from is None:
        return ()
    billed_from = window.billed_from
    lines: list[InvoiceLine] = []

    def add(kind: LineKind, description: str, quantity: int, amount: int) -> None:
        if amount > 0:
            lines.append(InvoiceLine(len(lines) + 1, kind, description, quantity, amount))

    _, after = period_bounds(period)
    plan = subscription.plan
    price = rates.monthly_paise(plan, after - timedelta(days=1))
    if price is not None:
        description = f"{PLAN_NAMES[plan]} plan, {month_name(period)}"
        if window.billed_days < window.days:
            description += f" ({window.billed_days} of {window.days} days)"
        add(
            LineKind.SUBSCRIPTION,
            description,
            window.billed_days,
            _round_div(price * window.billed_days, window.days),
        )

    billed = [e for e in usage if e.recorded_at >= billed_from]
    for channel, kind, description in (
        (Channel.WHATSAPP, LineKind.WHATSAPP, "WhatsApp messages"),
        (Channel.SMS, LineKind.SMS, "SMS messages (segments)"),
    ):
        rows = [e for e in billed if e.channel is channel]
        cost = sum(e.cost_millipaise for e in rows)
        add(kind, description, sum(e.units for e in rows), _round_div(cost, MILLIPAISE_PER_PAISA))

    markup = sum(e.cost_millipaise * e.markup_basis_points for e in billed)
    rates_used = {e.markup_basis_points for e in billed}
    label = "MediEase markup on messages"
    if len(rates_used) == 1:
        (basis_points,) = rates_used
        label += f" ({basis_points / 100:g}%)"
    add(LineKind.MARKUP, label, 1, _round_div(markup, MILLIPAISE_PER_PAISA * FULL_BASIS_POINTS))
    return tuple(lines)

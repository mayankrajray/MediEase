"""What a clinic's month comes to (M8-P5 rule 2; Q6, Q-P5-1, Q-P5-3, Q-P5-4)."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta

from mediease_api.domain.invoicing.draft import build_lines, month_window
from mediease_api.domain.invoicing.invoice import LineKind
from mediease_api.domain.invoicing.rates import Markup, PlanPrice, RateBook
from mediease_api.domain.invoicing.usage import UsageEntry
from mediease_api.domain.messaging.message import Channel
from mediease_api.domain.subscriptions.subscription import Plan, Subscription
from tests.builders import new_id

KOLKATA = "Asia/Kolkata"
RATES = RateBook(
    [
        PlanPrice(Plan.SOLO, date(2026, 1, 1), 200_000),
        PlanPrice(Plan.CLINIC, date(2026, 1, 1), 350_000),
        PlanPrice(Plan.CLINIC, date(2026, 12, 15), 360_000),
    ],
    [Markup(date(2026, 1, 1), 2_000)],
)
CREATED = datetime(2026, 1, 1, tzinfo=UTC)


def _subscription(
    plan: Plan = Plan.SOLO, *, trial_ends: datetime | None = None, has_trial: bool = True
) -> Subscription:
    started = trial_ends - timedelta(days=14) if trial_ends is not None else None
    return Subscription(
        clinic_id=new_id(),
        plan=plan,
        trial_started_at=started,
        trial_ends_at=trial_ends,
        created_at=CREATED,
        updated_at=CREATED,
        has_trial=has_trial,
    )


def _usage(
    channel: Channel, cost: int, at: datetime, *, units: int = 1, markup: int = 2_000
) -> UsageEntry:
    return UsageEntry(
        id=new_id(),
        clinic_id=new_id(),
        message_id=new_id(),
        channel=channel,
        category="utility",
        units=units,
        cost_millipaise=cost,
        markup_basis_points=markup,
        billing_period="2026-12",
        recorded_at=at,
    )


def _lines(subscription: Subscription, usage: list[UsageEntry] | None = None) -> list[tuple]:
    built = build_lines(
        subscription=subscription,
        period="2026-12",
        timezone=KOLKATA,
        rates=RATES,
        usage=usage or [],
    )
    assert [line.position for line in built] == list(range(1, len(built) + 1))
    return [(line.kind, line.description, line.quantity, line.amount_paise) for line in built]


def test_a_month_after_the_trial_is_the_plans_full_price() -> None:
    ended = datetime(2026, 11, 1, tzinfo=UTC)
    assert _lines(_subscription(trial_ends=ended)) == [
        (LineKind.SUBSCRIPTION, "Solo plan, December 2026", 31, 200_000)
    ]
    # A clinic from before plans owes no trial: billed from the month's start.
    assert _lines(_subscription(has_trial=False)) == [
        (LineKind.SUBSCRIPTION, "Solo plan, December 2026", 31, 200_000)
    ]


def test_q6_the_month_the_trial_ends_is_charged_by_days() -> None:
    # The trial ends at 10:00 IST on 14 Dec: 14-31 December is 18 of 31 days.
    ended = datetime(2026, 12, 14, 4, 30, tzinfo=UTC)
    window = month_window(_subscription(trial_ends=ended), "2026-12", KOLKATA)
    assert (window.days, window.billed_days, window.billed_from) == (31, 18, ended)
    # 2,00,000 x 18 / 31 = 1,16,129.03 paise, rounded half up once.
    assert _lines(_subscription(trial_ends=ended)) == [
        (LineKind.SUBSCRIPTION, "Solo plan, December 2026 (18 of 31 days)", 18, 116_129)
    ]


def test_q6_a_month_inside_the_trial_or_before_it_owes_nothing() -> None:
    inside = datetime(2027, 1, 3, tzinfo=UTC)
    usage = [_usage(Channel.WHATSAPP, 11_500, datetime(2026, 12, 20, tzinfo=UTC))]
    assert _lines(_subscription(trial_ends=inside), usage) == []
    # Trial ending exactly when the month ends (midnight IST) still covers the whole month.
    at_end = datetime(2026, 12, 31, 18, 30, tzinfo=UTC)
    assert _lines(_subscription(trial_ends=at_end), usage) == []
    # A trial never started (the clinic was never active).
    assert _lines(_subscription(), usage) == []


def test_q_p5_1_the_plan_is_priced_on_the_months_last_day() -> None:
    ended = datetime(2026, 1, 15, tzinfo=UTC)
    assert _lines(_subscription(Plan.CLINIC, trial_ends=ended)) == [
        (LineKind.SUBSCRIPTION, "Clinic plan, December 2026", 31, 360_000)
    ]
    # A plan with no price yet gets no subscription line.
    assert _lines(_subscription(Plan.PLUS, trial_ends=ended)) == []


def test_q_p5_3_q_p5_4_usage_from_the_trials_end_at_cost_then_the_markup() -> None:
    ended = datetime(2026, 12, 14, 4, 30, tzinfo=UTC)
    during, after = ended - timedelta(hours=1), ended + timedelta(days=2)
    usage = [
        _usage(Channel.WHATSAPP, 11_500, during),  # free: inside the trial
        _usage(Channel.WHATSAPP, 11_500, after),
        _usage(Channel.WHATSAPP, 11_500, after),
        _usage(Channel.SMS, 20_000, after, units=2),
    ]
    assert _lines(_subscription(trial_ends=ended), usage) == [
        (LineKind.SUBSCRIPTION, "Solo plan, December 2026 (18 of 31 days)", 18, 116_129),
        # 23,000 millipaise = 23 paise; 20,000 = 20 paise.
        (LineKind.WHATSAPP, "WhatsApp messages", 2, 23),
        (LineKind.SMS, "SMS messages (segments)", 2, 20),
        # 20% of 43,000 millipaise = 8,600 millipaise = 8.6 paise, rounded to 9.
        (LineKind.MARKUP, "MediEase markup on messages (20%)", 1, 9),
    ]


def test_rule_2_lines_that_come_to_nothing_are_left_out_and_mixed_markups_are_not_named() -> None:
    ended = datetime(2026, 1, 15, tzinfo=UTC)
    at = datetime(2026, 12, 20, tzinfo=UTC)
    tiny = [_usage(Channel.WHATSAPP, 400, at, markup=0)]  # 0.4 paise rounds to nothing
    assert _lines(_subscription(trial_ends=ended), tiny) == [
        (LineKind.SUBSCRIPTION, "Solo plan, December 2026", 31, 200_000)
    ]
    mixed = [
        _usage(Channel.WHATSAPP, 50_000, at, markup=2_000),
        _usage(Channel.WHATSAPP, 50_000, at, markup=1_250),
    ]
    assert _lines(_subscription(trial_ends=ended), mixed)[-1] == (
        LineKind.MARKUP,
        "MediEase markup on messages",
        1,
        16,  # 10 + 6.25 paise
    )

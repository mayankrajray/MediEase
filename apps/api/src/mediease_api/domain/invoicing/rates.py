"""Plan prices and the usage markup, each from the date it takes effect (M8 Q2, Q4).

Platform data. A plan's monthly price includes GST (the landing's pilot prices, M10-P1); MediEase
has no GSTIN yet, so nothing is added to it (M8 Q5). The markup is a percentage of the usage cost
in basis points (2,000 is 20%).
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date

from mediease_api.domain.shared.errors import InvalidValue
from mediease_api.domain.subscriptions.subscription import Plan

FULL_BASIS_POINTS = 10_000


@dataclass(frozen=True, slots=True)
class PlanPrice:
    plan: Plan
    effective_from: date
    monthly_paise: int

    def __post_init__(self) -> None:
        if self.monthly_paise < 0:
            raise InvalidValue("monthly_paise", "must not be negative")


@dataclass(frozen=True, slots=True)
class Markup:
    effective_from: date
    basis_points: int

    def __post_init__(self) -> None:
        if not 0 <= self.basis_points <= FULL_BASIS_POINTS:
            raise InvalidValue("basis_points", f"must be 0-{FULL_BASIS_POINTS}")


class RateBook:
    """The prices and markups in force on a given day."""

    def __init__(self, prices: Iterable[PlanPrice] = (), markups: Iterable[Markup] = ()) -> None:
        self._prices = sorted(prices, key=lambda p: p.effective_from, reverse=True)
        self._markups = sorted(markups, key=lambda m: m.effective_from, reverse=True)

    def monthly_paise(self, plan: Plan, on: date) -> int | None:
        """The plan's monthly price on ``on``, or None if no price had taken effect yet."""
        for price in self._prices:
            if price.plan is plan and price.effective_from <= on:
                return price.monthly_paise
        return None

    def markup_basis_points(self, on: date) -> int:
        """The markup on ``on``; none before the first one takes effect."""
        for markup in self._markups:
            if markup.effective_from <= on:
                return markup.basis_points
        return 0

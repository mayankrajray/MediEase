"""Last month's MediEase invoice drafts for ``make seed`` (M8-P5, issue #122; local only).

The ops billing console and the owner's invoices page need a month to show. So, for
``sample-clinic`` and ``sample-clinic-two``, once each:

- a few delivered, priced WhatsApp messages last month (in the clinic's zone), each written to the
  usage ledger as the status webhook would;
- the month's draft invoice, built by the month-end job's own code (``draft_month``).

Messages go to the clinic's first patient; a clinic without patients gets its draft from the plan
alone. A freshly seeded clinic is in its trial, which would cover last month and leave nothing to
bill, so its trial is moved (local data only) to have ended on the 10th of last month: the draft
then shows the plan charged by days and the usage after the trial. Running
``make seed`` again adds nothing: the messages' idempotency keys and the month's open invoice
stop it. Every name and number is invented. ``seed.main`` runs this last, ``APP_ENV=local`` only.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from uuid import UUID

from sqlalchemy import Engine, text

from mediease_api.application.invoicing.drafts import draft_month
from mediease_api.bootstrap import SeedDependencies
from mediease_api.domain.invoicing.usage import (
    UsageEntry,
    billing_period,
    period_bounds,
    previous_period,
)
from mediease_api.domain.messaging.message import Channel
from mediease_api.domain.shared.time import local_day_start
from mediease_api.domain.subscriptions.subscription import TRIAL_DAYS

# (slug, delivered messages last month)
CLINICS: tuple[tuple[str, int], ...] = (("sample-clinic", 6), ("sample-clinic-two", 3))
COST_MILLIPAISE = 11_500  # a utility message at the 2026 rate (prices.yaml)
MARKUP_BASIS_POINTS = 2_000

_MESSAGE = text(
    """
    INSERT INTO messages (id, clinic_id, patient_id, source_type, source_id, channel, provider,
                          template_key, template_version, language, variables,
                          to_phone_encrypted, idempotency_key, status, provider_message_id,
                          sent_at, delivered_at, cost_millipaise, pricing_category,
                          created_at, updated_at)
    SELECT :id, c.id, p.id, 'APPOINTMENT', gen_random_uuid(), 'WHATSAPP', 'whatsapp',
           'booking_confirmed', 1, 'en', '{}'::jsonb, 'seed-not-a-phone', :key, 'DELIVERED',
           :key, :at, :at, :cost, 'utility', :at, :at
    FROM clinics c JOIN patients p ON p.clinic_id = c.id
    WHERE c.slug = :slug
    ORDER BY p.created_at
    LIMIT 1
    ON CONFLICT (idempotency_key) DO NOTHING
    """
)


@dataclass
class InvoiceSeedReport:
    drafted: list[str] = field(default_factory=list)
    messages: int = 0


def seed_invoice_history(deps: SeedDependencies, *, engine: Engine) -> InvoiceSeedReport:
    report = InvoiceSeedReport()
    now = deps.clock.now()
    for slug, count in CLINICS:
        with deps.uow as uow:
            clinic = uow.clinics.get_by_slug(slug)
            if clinic is None:
                continue
            period = previous_period(billing_period(now, clinic.timezone))
            if uow.tenant(clinic.id).invoices.for_period(period) is not None:
                continue
        first, _ = period_bounds(period)
        start = local_day_start(first, clinic.timezone) + timedelta(hours=10)
        trial_end = start + timedelta(days=9)  # 10:00 on the 10th of last month
        with deps.uow as uow:
            subscription = uow.subscriptions.get(clinic.id, for_update=True)
            # A clinic owed no trial, or whose trial already ended by then, keeps its dates.
            if (
                subscription is not None
                and subscription.has_trial
                and (subscription.trial_ends_at is None or subscription.trial_ends_at > trial_end)
            ):
                uow.subscriptions.update(
                    replace(
                        subscription,
                        trial_started_at=trial_end - timedelta(days=TRIAL_DAYS),
                        trial_ends_at=trial_end,
                    )
                )
                uow.commit()
        written: list[tuple[UUID, datetime]] = []
        with engine.begin() as conn:
            for n in range(count):
                at = start + timedelta(days=3 * n + 1, hours=n)
                key = f"seed-invoice:{slug}:{period}:{n}"
                message_id = deps.ids.new_id()
                params = {"id": message_id, "slug": slug, "key": key, "at": at}
                if conn.execute(_MESSAGE, {**params, "cost": COST_MILLIPAISE}).rowcount:
                    written.append((message_id, at))
        with deps.uow as uow:
            tenant = uow.tenant(clinic.id)
            for message_id, at in written:
                tenant.usage.add(
                    UsageEntry(
                        id=deps.ids.new_id(),
                        clinic_id=clinic.id,
                        message_id=message_id,
                        channel=Channel.WHATSAPP,
                        category="utility",
                        units=1,
                        cost_millipaise=COST_MILLIPAISE,
                        markup_basis_points=MARKUP_BASIS_POINTS,
                        billing_period=period,
                        recorded_at=at,
                    )
                )
            invoice = draft_month(uow, clinic.id, period, ids=deps.ids, now=now)
            uow.commit()
        report.messages += len(written)
        if invoice is not None:
            report.drafted.append(f"{slug} {period}")
    return report

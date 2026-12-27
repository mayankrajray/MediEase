"""Recurring jobs (spec R9e) and retention (DATA_MODEL "Retention and erasure").

A recurring job is enqueued once per period. Its ``dedupe_key`` names the period, so any number of
workers ticking at once still produce one job.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from mediease_api.domain.jobs.job import (
    APPLICATION_PURGE_KIND,
    INVOICE_SWEEP_KIND,
    MEDICINE_DUE_SWEEP_KIND,
    NO_SHOW_SWEEP_KIND,
    PURGE_KIND,
    RECONCILE_KIND,
    REQUEST_EXPIRY_SWEEP_KIND,
    UPLOAD_SWEEP_KIND,
)
from mediease_api.domain.shared.time import require_utc

_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


@dataclass(frozen=True, slots=True)
class Recurring:
    kind: str
    period: timedelta


# The platform's recurring jobs. Clinic jobs are never recurring from here; they are enqueued by
# the change that needs them.
RECURRING: tuple[Recurring, ...] = (
    Recurring(PURGE_KIND, timedelta(days=1)),
    # M5-P3: re-run stored webhook events that did not process, and count unconfirmed messages.
    Recurring(RECONCILE_KIND, timedelta(hours=1)),
    # M5-P4: bookings an hour past their session become NO_SHOW (appointments R10).
    Recurring(NO_SHOW_SWEEP_KIND, timedelta(minutes=5)),
    # M6b-P5: open booking requests past their deadline become EXPIRED (booking-requests R32).
    Recurring(REQUEST_EXPIRY_SWEEP_KIND, timedelta(minutes=5)),
    # M6b-P6: medicine-due notices for the reminder choices patients turned on (portal R66).
    Recurring(MEDICINE_DUE_SWEEP_KIND, timedelta(minutes=5)),
    # M6c-P1: applications never confirmed, 72 hours after submission (clinic-onboarding R14).
    Recurring(APPLICATION_PURGE_KIND, timedelta(hours=1)),
    # M7b (prescription-uploads R18): abandoned uploads, expired checks and 30-day-old rows.
    Recurring(UPLOAD_SWEEP_KIND, timedelta(minutes=10)),
    # M8-P5 (rule 2): each clinic's invoice draft for the month that just ended in its zone.
    Recurring(INVOICE_SWEEP_KIND, timedelta(hours=1)),
)


def period_start(now: datetime, period: timedelta) -> datetime:
    """The start of the period (UTC, counted from the epoch) that contains ``now``."""
    now = require_utc(now, "now")
    elapsed = now - _EPOCH
    return _EPOCH + (elapsed // period) * period


def dedupe_key(recurring: Recurring, now: datetime) -> str:
    return f"{recurring.kind}:{period_start(now, recurring.period).strftime('%Y%m%dT%H%M%SZ')}"


# How long after expiry (or after a job finished) rows are kept.
TOKEN_RETENTION = timedelta(days=30)
LINK_RETENTION = timedelta(days=30)
JOB_RETENTION = timedelta(days=30)
DEAD_JOB_RETENTION = timedelta(days=90)
# M5-P3: stored webhook bodies (statuses only, no text or phone numbers) are kept a week.
WEBHOOK_EVENT_RETENTION = timedelta(days=7)
NOTIFICATION_RETENTION = timedelta(days=90)


@dataclass(frozen=True, slots=True)
class RetentionCutoffs:
    """Rows expired or finished before these instants are deleted."""

    refresh_tokens: datetime
    patient_links: datetime
    finished_jobs: datetime
    dead_jobs: datetime
    webhook_events: datetime | None = None
    # M6a-P7 (decision 8A): notifications 90 days after they were created.
    notifications: datetime | None = None
    # M6b-P3b (R53): dose records whose keep-until day is before this one.
    dose_records: date | None = None

    @classmethod
    def at(cls, now: datetime) -> RetentionCutoffs:
        now = require_utc(now, "now")
        return cls(
            refresh_tokens=now - TOKEN_RETENTION,
            patient_links=now - LINK_RETENTION,
            finished_jobs=now - JOB_RETENTION,
            dead_jobs=now - DEAD_JOB_RETENTION,
            webhook_events=now - WEBHOOK_EVENT_RETENTION,
            notifications=now - NOTIFICATION_RETENTION,
            dose_records=now.date(),
        )


@dataclass(frozen=True, slots=True)
class PurgeCounts:
    refresh_tokens: int
    patient_links: int
    jobs: int
    webhook_events: int = 0
    # M6a-P4: email tokens 30 days after they expired.
    email_tokens: int = 0
    notifications: int = 0
    dose_records: int = 0
    # M6b-P6 (portal R61): patient notifications, 90 days after they were created.
    patient_notifications: int = 0

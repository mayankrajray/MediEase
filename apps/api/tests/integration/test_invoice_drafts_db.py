"""The month-end invoice drafts in PostgreSQL (M8-P5 rules 2 and 3; FR-BIL-WA-02).

The sweep enqueues one draft job per active clinic and month; each job drafts its own clinic's
month once, from that clinic's ledger only, and never a month that is not the one that just ended.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session, sessionmaker

from mediease_api.adapters.ids.uuid7 import Uuid7Generator
from mediease_api.application.invoicing.drafts import DraftInvoice, SweepInvoiceDrafts, draft_month
from mediease_api.domain.clinics.clinic import ClinicStatus
from mediease_api.domain.identity.membership import Role
from mediease_api.domain.invoicing.invoice import InvoiceStatus, LineKind
from mediease_api.domain.invoicing.usage import UsageEntry
from mediease_api.domain.jobs.job import DRAFT_INVOICE_KIND, INVOICE_SWEEP_KIND, ClaimedJob
from mediease_api.domain.messaging.message import Channel, Message, SourceType
from mediease_api.domain.patients.patient import Language
from mediease_api.domain.subscriptions.subscription import Plan, Subscription
from tests.builders import a_clinic, a_membership, a_patient, a_user, new_id
from tests.conftest import UowFactory
from tests.fakes import FakeClock

IDS = Uuid7Generator()
# 10:00 IST on 1 January 2027: December 2026 has just ended in Kolkata.
NEW_YEAR = datetime(2027, 1, 1, 4, 30, tzinfo=UTC)
DECEMBER = datetime(2026, 12, 20, 6, 0, tzinfo=UTC)


def _clinic(
    uow_factory: UowFactory,
    *,
    plan: Plan = Plan.SOLO,
    trial_ends: datetime | None = datetime(2026, 11, 1, tzinfo=UTC),
    status: ClinicStatus = ClinicStatus.ACTIVE,
) -> tuple[UUID, UUID]:
    """A clinic with its owner, one patient and a subscription: (clinic, patient)."""
    with uow_factory() as uow:
        clinic, owner = a_clinic(), a_user()
        clinic.activate(active_owner_count=1, now=DECEMBER)
        if status is ClinicStatus.SUSPENDED:
            clinic.suspend(now=DECEMBER)
        uow.clinics.add(clinic)
        uow.users.add(owner)
        staff = uow.tenant(clinic.id)
        staff.memberships.add(a_membership(clinic.id, owner.id, Role.OWNER))
        patient = a_patient(clinic.id, owner.id)
        staff.patients.add(patient)
        started = trial_ends - timedelta(days=14) if trial_ends is not None else None
        uow.subscriptions.add(
            Subscription(
                clinic_id=clinic.id,
                plan=plan,
                trial_started_at=started,
                trial_ends_at=trial_ends,
                created_at=DECEMBER,
                updated_at=DECEMBER,
                has_trial=trial_ends is not None,
            )
        )
        uow.commit()
    return clinic.id, patient.id


def _usage(uow_factory: UowFactory, clinic_id: UUID, patient_id: UUID, cost: int) -> None:
    message = Message.prepare(
        id=new_id(),
        clinic_id=clinic_id,
        patient_id=patient_id,
        source_type=SourceType.REMINDER,
        source_id=new_id(),
        channel=Channel.WHATSAPP,
        provider="whatsapp_cloud",
        template_key="follow_up_due",
        template_version=1,
        language=Language.EN,
        variables={},
        to_phone_encrypted="ciphertext",
        idempotency_key=f"test:{new_id()}",
        request_id=None,
        job_id=None,
        now=DECEMBER,
    )
    with uow_factory() as uow:
        staff = uow.tenant(clinic_id)
        staff.messages.add(message)
        staff.usage.add(
            UsageEntry(
                id=new_id(),
                clinic_id=clinic_id,
                message_id=message.id,
                channel=Channel.WHATSAPP,
                category="utility",
                units=1,
                cost_millipaise=cost,
                markup_basis_points=2_000,
                billing_period="2026-12",
                recorded_at=DECEMBER,
            )
        )
        uow.commit()


def _job(kind: str, clinic_id: UUID | None = None, **payload: Any) -> ClaimedJob:
    return ClaimedJob(
        id=new_id(),
        kind=kind,
        clinic_id=clinic_id,
        payload=payload,
        attempts=1,
        max_attempts=5,
        request_id=None,
        locked_by="test-worker",
    )


def _queued(session_factory: sessionmaker[Session]) -> list[Any]:
    with session_factory() as session:
        return list(
            session.execute(
                text("SELECT clinic_id, payload, dedupe_key FROM jobs WHERE kind = :k"),
                {"k": DRAFT_INVOICE_KIND},
            )
        )


def test_rule_2_the_sweep_enqueues_one_draft_per_active_clinic_and_month(
    uow_factory: UowFactory, session_factory: sessionmaker[Session]
) -> None:
    active, _ = _clinic(uow_factory)
    _clinic(uow_factory, status=ClinicStatus.SUSPENDED)
    sweep = SweepInvoiceDrafts(uow=uow_factory(), clock=FakeClock(NEW_YEAR), ids=IDS)
    sweep(_job(INVOICE_SWEEP_KIND))
    sweep(_job(INVOICE_SWEEP_KIND))  # an hour later: the same month, nothing new
    [queued] = _queued(session_factory)
    assert (queued.clinic_id, queued.payload) == (active, {"period": "2026-12"})
    assert queued.dedupe_key == f"{DRAFT_INVOICE_KIND}:{active}:2026-12"


def test_rule_2_each_clinics_draft_holds_only_its_own_month(uow_factory: UowFactory) -> None:
    a, patient_a = _clinic(uow_factory)
    b, patient_b = _clinic(uow_factory, plan=Plan.CLINIC)
    _usage(uow_factory, a, patient_a, 11_500)
    _usage(uow_factory, a, patient_a, 11_500)
    _usage(uow_factory, b, patient_b, 50_000)
    draft = DraftInvoice(uow=uow_factory(), clock=FakeClock(NEW_YEAR), ids=IDS)
    draft(_job(DRAFT_INVOICE_KIND, a, period="2026-12"))
    draft(_job(DRAFT_INVOICE_KIND, b, period="2026-12"))
    draft(_job(DRAFT_INVOICE_KIND, a, period="2026-12"))  # repeated: still one

    with uow_factory() as uow:
        invoice_a = uow.tenant(a).invoices.for_period("2026-12")
        invoice_b = uow.tenant(b).invoices.for_period("2026-12")
        assert len(uow.tenant(a).invoices.list(list(InvoiceStatus))) == 1
    assert invoice_a is not None and invoice_b is not None
    assert [(line.kind, line.amount_paise) for line in invoice_a.lines] == [
        (LineKind.SUBSCRIPTION, 200_000),
        (LineKind.WHATSAPP, 23),
        (LineKind.MARKUP, 5),
    ]
    assert [(line.kind, line.amount_paise) for line in invoice_b.lines] == [
        (LineKind.SUBSCRIPTION, 350_000),
        (LineKind.WHATSAPP, 50),
        (LineKind.MARKUP, 10),
    ]
    assert (invoice_a.status, invoice_a.plan, invoice_a.total_paise) == (
        InvoiceStatus.DRAFT,
        Plan.SOLO,
        200_028,
    )
    assert (invoice_a.unpriced_messages, invoice_a.unrecorded_messages) == (0, 0)


def test_rule_2_only_the_month_that_just_ended_is_drafted_by_the_job(
    uow_factory: UowFactory,
) -> None:
    clinic_id, _ = _clinic(uow_factory)
    draft = DraftInvoice(uow=uow_factory(), clock=FakeClock(NEW_YEAR), ids=IDS)
    draft(_job(DRAFT_INVOICE_KIND, clinic_id, period="2026-11"))  # stale
    draft(_job(DRAFT_INVOICE_KIND, clinic_id, period="2027-01"))  # not ended
    with uow_factory() as uow:
        assert uow.tenant(clinic_id).invoices.list(list(InvoiceStatus)) == []


def test_rule_2_a_month_wholly_in_the_trial_gets_no_invoice_and_a_void_one_is_redrafted_on_purpose(
    uow_factory: UowFactory,
) -> None:
    in_trial, _ = _clinic(uow_factory, trial_ends=datetime(2027, 1, 5, tzinfo=UTC))
    paying, _ = _clinic(uow_factory)
    with uow_factory() as uow:
        assert draft_month(uow, in_trial, "2026-12", ids=IDS, now=NEW_YEAR) is None
        first = draft_month(uow, paying, "2026-12", ids=IDS, now=NEW_YEAR)
        assert first is not None
        assert draft_month(uow, paying, "2026-12", ids=IDS, now=NEW_YEAR) is None
        uow.commit()
    with uow_factory() as uow:
        invoices = uow.tenant(paying).invoices
        stored = invoices.get(first.id, for_update=True)
        assert stored is not None
        owner = uow.tenant(paying).memberships.list()[0].user_id
        stored.void(by=owner, now=NEW_YEAR)
        invoices.update(stored)
        again = draft_month(uow, paying, "2026-12", ids=IDS, now=NEW_YEAR)
        uow.commit()
    assert again is not None and again.id != first.id

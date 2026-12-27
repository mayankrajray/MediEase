"""MediEase's invoices to clinics in PostgreSQL (M8-P5 step 1; FR-BIL-WA-02).

The seeded prices and markup (migration 0045), the append-only usage ledger, invoices with their
lines, one open invoice per clinic and month, and the number series under concurrent issues.
"""

from __future__ import annotations

import threading
from datetime import UTC, date, datetime, timedelta
from uuid import UUID

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from mediease_api.domain.identity.membership import Role
from mediease_api.domain.invoicing.invoice import Invoice, InvoiceLine, InvoiceStatus, LineKind
from mediease_api.domain.invoicing.usage import UsageEntry
from mediease_api.domain.messaging.message import Channel, Message, SourceType
from mediease_api.domain.patients.patient import Language
from mediease_api.domain.shared.phone import PhoneNumber
from mediease_api.domain.subscriptions.subscription import Plan
from tests.builders import a_clinic, a_membership, a_patient, a_user, new_id
from tests.conftest import UowFactory

NOW = datetime(2026, 12, 27, 6, 0, tzinfo=UTC)


def _clinic(uow_factory: UowFactory) -> tuple[UUID, UUID, UUID]:
    """A clinic with its owner and one patient: (clinic, owner user, patient)."""
    with uow_factory() as uow:
        clinic, owner = a_clinic(), a_user()
        uow.clinics.add(clinic)
        uow.users.add(owner)
        staff = uow.tenant(clinic.id)
        staff.memberships.add(a_membership(clinic.id, owner.id, Role.OWNER))
        patient = a_patient(clinic.id, owner.id, phone=PhoneNumber.parse("9000000002"))
        staff.patients.add(patient)
        uow.commit()
    return clinic.id, owner.id, patient.id


def _message(uow_factory: UowFactory, clinic_id: UUID, patient_id: UUID) -> UUID:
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
        now=NOW,
    )
    with uow_factory() as uow:
        uow.tenant(clinic_id).messages.add(message)
        uow.commit()
    return message.id


def _entry(clinic_id: UUID, message_id: UUID, period: str = "2026-12") -> UsageEntry:
    return UsageEntry(
        id=new_id(),
        clinic_id=clinic_id,
        message_id=message_id,
        channel=Channel.WHATSAPP,
        category="utility",
        units=1,
        cost_millipaise=11_500,
        markup_basis_points=2_000,
        billing_period=period,
        recorded_at=NOW,
    )


def _draft(clinic_id: UUID, period: str = "2026-11") -> Invoice:
    return Invoice.draft(
        id=new_id(),
        clinic_id=clinic_id,
        period=period,
        plan=Plan.SOLO,
        lines=(
            InvoiceLine(1, LineKind.SUBSCRIPTION, "Solo plan, November 2026", 1, 200_000),
            InvoiceLine(2, LineKind.WHATSAPP, "WhatsApp messages", 1, 12),
        ),
        unpriced_messages=1,
        unrecorded_messages=0,
        now=NOW,
    )


def test_q2_q4_migration_0045_seeds_the_pilot_prices_and_the_20_percent_markup(
    uow_factory: UowFactory,
) -> None:
    with uow_factory() as uow:
        book = uow.rates.book()
    day = date(2026, 12, 27)
    assert [book.monthly_paise(plan, day) for plan in (Plan.SOLO, Plan.CLINIC, Plan.PLUS)] == [
        200_000,
        350_000,
        500_000,
    ]
    assert book.markup_basis_points(day) == 2_000


def test_rule_1_the_ledger_keeps_one_row_per_message_and_refuses_changes(
    uow_factory: UowFactory, session_factory: sessionmaker[Session]
) -> None:
    clinic_id, _, patient_id = _clinic(uow_factory)
    message_id = _message(uow_factory, clinic_id, patient_id)
    entry = _entry(clinic_id, message_id)
    with uow_factory() as uow:
        uow.tenant(clinic_id).usage.add(entry)
        uow.commit()
    with uow_factory() as uow:
        usage = uow.tenant(clinic_id).usage
        assert usage.for_period("2026-12") == [entry]
        assert usage.for_period("2026-11") == []

    with uow_factory() as uow, pytest.raises(IntegrityError):
        uow.tenant(clinic_id).usage.add(_entry(clinic_id, message_id))
    for statement in (
        "UPDATE messaging_usage SET cost_millipaise = 1",
        "DELETE FROM messaging_usage",
        "TRUNCATE messaging_usage",
    ):
        with session_factory() as session, pytest.raises(DBAPIError, match="SUB_USAGE_APPEND_ONLY"):
            session.execute(text(statement))


def test_rule_3_unpriced_and_unrecorded_messages_are_counted_for_ops(
    uow_factory: UowFactory, session_factory: sessionmaker[Session]
) -> None:
    clinic_id, _, patient_id = _clinic(uow_factory)
    unpriced, priced, recorded = (_message(uow_factory, clinic_id, patient_id) for _ in range(3))
    delivered = NOW - timedelta(days=1)
    with session_factory() as session:
        session.execute(
            text(
                "UPDATE messages SET status = 'DELIVERED', sent_at = :at, delivered_at = :at,"
                " sending_started_at = NULL,"
                " provider_message_id = 'p-' || id::text,"
                " cost_millipaise = CASE WHEN id = :unpriced THEN NULL ELSE 11500 END"
                " WHERE id IN (:unpriced, :priced, :recorded)"
            ),
            {"at": delivered, "unpriced": unpriced, "priced": priced, "recorded": recorded},
        )
        session.commit()
    with uow_factory() as uow:
        uow.tenant(clinic_id).usage.add(_entry(clinic_id, recorded))
        uow.commit()
    start, end = NOW - timedelta(days=2), NOW
    with uow_factory() as uow:
        usage = uow.tenant(clinic_id).usage
        assert (usage.unpriced_messages(start, end), usage.unrecorded_messages(start, end)) == (
            1,
            1,
        )
        assert usage.unpriced_messages(NOW, NOW + timedelta(days=1)) == 0


def test_rule_5_one_open_invoice_per_clinic_and_month_with_its_lines(
    uow_factory: UowFactory,
) -> None:
    clinic_id, owner_id, _ = _clinic(uow_factory)
    draft = _draft(clinic_id)
    with uow_factory() as uow:
        uow.tenant(clinic_id).invoices.add(draft)
        uow.commit()
    with uow_factory() as uow:
        invoices = uow.tenant(clinic_id).invoices
        assert invoices.get(draft.id) == draft
        assert invoices.for_period("2026-11") == draft
        assert invoices.for_period("2026-10") is None
        assert invoices.list([InvoiceStatus.DRAFT]) == [draft]
        assert invoices.list([InvoiceStatus.ISSUED]) == []

    with uow_factory() as uow, pytest.raises(IntegrityError):
        uow.tenant(clinic_id).invoices.add(_draft(clinic_id))

    # A void month may be drafted again.
    with uow_factory() as uow:
        invoices = uow.tenant(clinic_id).invoices
        voided = invoices.get(draft.id, for_update=True)
        assert voided is not None
        voided.void(by=owner_id, now=NOW)
        invoices.update(voided)
        again = _draft(clinic_id)
        invoices.add(again)
        uow.commit()
    with uow_factory() as uow:
        invoices = uow.tenant(clinic_id).invoices
        assert invoices.for_period("2026-11") == again
        stored = invoices.get(draft.id)
        assert stored is not None and stored.status is InvoiceStatus.VOID


def test_rule_4_an_issued_invoice_keeps_its_number(uow_factory: UowFactory) -> None:
    clinic_id, owner_id, _ = _clinic(uow_factory)
    draft = _draft(clinic_id)
    with uow_factory() as uow:
        invoices = uow.tenant(clinic_id).invoices
        invoices.add(draft)
        draft.issue(seq=uow.invoice_series.next_seq("2026-27"), by=owner_id, now=NOW)
        invoices.update(draft)
        uow.commit()
    with uow_factory() as uow:
        stored = uow.tenant(clinic_id).invoices.get(draft.id)
    assert stored == draft
    assert stored is not None and stored.number == "ME/2026-27/0001"


def test_q7_concurrent_issues_take_different_numbers(uow_factory: UowFactory) -> None:
    results: list[int] = []
    barrier = threading.Barrier(2)

    def take() -> None:
        with uow_factory() as uow:
            barrier.wait()
            results.append(uow.invoice_series.next_seq("2030-31"))
            uow.commit()

    threads = [threading.Thread(target=take) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=20)
    assert sorted(results) == [1, 2]
    with uow_factory() as uow:
        assert uow.invoice_series.next_seq("2030-31") == 3
        assert uow.invoice_series.next_seq("2031-32") == 1

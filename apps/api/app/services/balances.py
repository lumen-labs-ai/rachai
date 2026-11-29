"""Saldos do grupo, calculados na leitura (ADRs 0005 e 0010). Nada é gravado."""

import uuid
from dataclasses import dataclass

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.db import use_single_snapshot
from app.models import Expense, ExpenseShare, Payment
from app.services.access import GroupAccess
from app.services.participants import participants_of
from app.services.transfers import Transfer, suggest_transfers


@dataclass(frozen=True)
class Balance:
    participant_id: uuid.UUID
    paid_cents: int
    share_cents: int
    sent_cents: int
    received_cents: int

    @property
    def balance_cents(self) -> int:
        return self.paid_cents - self.share_cents + self.sent_cents - self.received_cents


@dataclass(frozen=True)
class GroupBalances:
    balances: list[Balance]
    transfers: list[Transfer]


def _sum_by_participant(session: Session, query: Select) -> dict[uuid.UUID, int]:
    # `sum()` de `bigint` volta como `numeric` (`Decimal`): vira `int`, nunca `float`.
    return {participant_id: int(total) for participant_id, total in session.execute(query)}


def balances_of(session: Session, group_id: uuid.UUID) -> list[Balance]:
    """Cinco consultas, com as somas feitas no PostgreSQL. Quem chama já conferiu o acesso e
    garante que nada muda entre elas: um retrato único, ou o grupo bloqueado."""
    participants = participants_of(session, group_id)
    paid = _sum_by_participant(
        session,
        select(Expense.paid_by_id, func.sum(Expense.amount_cents))
        .where(Expense.group_id == group_id)
        .group_by(Expense.paid_by_id),
    )
    shares = _sum_by_participant(
        session,
        select(ExpenseShare.participant_id, func.sum(ExpenseShare.share_cents))
        .join(Expense, Expense.id == ExpenseShare.expense_id)
        .where(Expense.group_id == group_id)
        .group_by(ExpenseShare.participant_id),
    )
    active = (Payment.group_id == group_id, Payment.canceled_at.is_(None))
    sent = _sum_by_participant(
        session,
        select(Payment.from_participant_id, func.sum(Payment.amount_cents))
        .where(*active)
        .group_by(Payment.from_participant_id),
    )
    received = _sum_by_participant(
        session,
        select(Payment.to_participant_id, func.sum(Payment.amount_cents))
        .where(*active)
        .group_by(Payment.to_participant_id),
    )
    return [
        Balance(
            person.id,
            paid.get(person.id, 0),
            shares.get(person.id, 0),
            sent.get(person.id, 0),
            received.get(person.id, 0),
        )
        for person in participants
    ]


def get_balances(session: Session, access: GroupAccess) -> GroupBalances:
    """Sempre 6 consultas, sobre um único retrato do banco."""
    use_single_snapshot(session)
    access.find(session)  # consulta 1: o grupo, já conferindo o acesso
    balances = balances_of(session, access.group_id)  # consultas 2 a 6
    transfers = suggest_transfers([(item.participant_id, item.balance_cents) for item in balances])
    return GroupBalances(balances, transfers)

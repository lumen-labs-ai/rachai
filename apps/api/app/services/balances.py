"""Saldos do grupo, calculados na leitura (ADR 0005). Nada é gravado."""

import uuid
from dataclasses import dataclass

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.db import use_single_snapshot
from app.models import Expense, ExpenseShare
from app.services.access import GroupAccess
from app.services.participants import participants_of
from app.services.transfers import Transfer, suggest_transfers


@dataclass(frozen=True)
class Balance:
    participant_id: uuid.UUID
    paid_cents: int
    share_cents: int

    @property
    def balance_cents(self) -> int:
        return self.paid_cents - self.share_cents


@dataclass(frozen=True)
class GroupBalances:
    balances: list[Balance]
    transfers: list[Transfer]


def _sum_by_participant(session: Session, query: Select) -> dict[uuid.UUID, int]:
    # `sum()` de `bigint` volta como `numeric` (`Decimal`): vira `int`, nunca `float`.
    return {participant_id: int(total) for participant_id, total in session.execute(query)}


def get_balances(session: Session, access: GroupAccess) -> GroupBalances:
    """Sempre 4 consultas, com as somas feitas no PostgreSQL, sobre um único retrato."""
    use_single_snapshot(session)
    access.find(session)  # consulta 1: o grupo, já conferindo o acesso
    group_id = access.group_id
    participants = participants_of(session, group_id)  # consulta 2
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
    balances = [
        Balance(person.id, paid.get(person.id, 0), shares.get(person.id, 0))
        for person in participants
    ]
    transfers = suggest_transfers([(item.participant_id, item.balance_cents) for item in balances])
    return GroupBalances(balances, transfers)

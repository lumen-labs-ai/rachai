import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.db import use_single_snapshot
from app.errors import NotInGroupError
from app.models import Expense, ExpenseShare
from app.services.groups import get_group
from app.services.participants import list_participants
from app.services.split import split_evenly


def create_expense(
    session: Session,
    group_id: uuid.UUID,
    *,
    description: str,
    amount_cents: int,
    paid_by_id: uuid.UUID,
    split_between_ids: Sequence[uuid.UUID] | None = None,
) -> Expense:
    """Salva a despesa e as partes em uma só transação.

    O banco não confere se as pessoas são do grupo nem a soma das partes (ADR 0004): toda
    escrita de despesa passa por aqui. Sem `split_between_ids`, divide com todos os
    participantes que o grupo tem agora.
    """
    participants = list_participants(session, group_id)  # 404; na ordem de inclusão
    members = {participant.id for participant in participants}

    outside = []
    if paid_by_id not in members:
        outside.append("paid_by_id")
    if split_between_ids is not None and not members.issuperset(split_between_ids):
        outside.append("split_between_ids")
    if outside:
        raise NotInGroupError(outside)

    # A ordem das partes é a do grupo, não a da requisição.
    chosen = members if split_between_ids is None else set(split_between_ids)
    people = [participant for participant in participants if participant.id in chosen]
    amounts = split_evenly(amount_cents, len(people))

    expense = Expense(
        group_id=group_id,
        paid_by_id=paid_by_id,
        description=description,
        amount_cents=amount_cents,
        share_rows=[
            ExpenseShare(participant=person, share_cents=share)
            for person, share in zip(people, amounts, strict=True)
        ],
    )
    session.add(expense)
    session.commit()
    return expense


def list_expenses(session: Session, group_id: uuid.UUID) -> Sequence[Expense]:
    """Da mais nova para a mais antiga; empate por `id`. As partes vêm junto."""
    # Totais e partes vêm em consultas separadas: precisam ser da mesma versão.
    use_single_snapshot(session)
    get_group(session, group_id)
    query = (
        select(Expense)
        .where(Expense.group_id == group_id)
        .order_by(Expense.created_at.desc(), Expense.id)
        .options(selectinload(Expense.share_rows).joinedload(ExpenseShare.participant))
    )
    return session.scalars(query).all()

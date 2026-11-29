"""Despesas.

O banco não confere se as pessoas são do grupo nem a soma das partes (ADR 0004): toda
escrita de despesa passa por aqui. Editar e excluir bloqueiam a linha da despesa antes de
conferir a versão (ADR 0006).
"""

import uuid
from collections.abc import Collection, Sequence

from sqlalchemy import Select, select
from sqlalchemy.orm import Session, selectinload

from app.db import use_single_snapshot
from app.errors import ExpenseChangedError, ExpenseNotFoundError, NotInGroupError
from app.models import Expense, ExpenseShare, Participant
from app.services.access import GroupAccess, GroupLock
from app.services.participants import participants_of
from app.services.split import split_evenly


def create_expense(
    session: Session,
    access: GroupAccess,
    *,
    description: str,
    amount_cents: int,
    paid_by_id: uuid.UUID,
    split_between_ids: Sequence[uuid.UUID] | None = None,
) -> Expense:
    """Salva a despesa e as partes em uma só transação.

    Sem `split_between_ids`, divide com todos os participantes que o grupo tem agora.
    """
    access.find(session, GroupLock.SHARED)
    participants = participants_of(session, access.group_id)  # na ordem de inclusão
    _check_members(participants, paid_by_id, split_between_ids)

    chosen = _ids(participants) if split_between_ids is None else set(split_between_ids)
    expense = Expense(
        group_id=access.group_id,
        paid_by_id=paid_by_id,
        description=description,
        amount_cents=amount_cents,
        share_rows=_new_shares(participants, chosen, amount_cents),
    )
    session.add(expense)
    session.commit()
    return expense


def update_expense(
    session: Session,
    access: GroupAccess,
    expense_id: uuid.UUID,
    *,
    description: str,
    amount_cents: int,
    paid_by_id: uuid.UUID,
    version: int,
    split_between_ids: Sequence[uuid.UUID] | None = None,
) -> Expense:
    """Substitui os dados, recalcula as partes e soma 1 à versão.

    Sem `split_between_ids`, a divisão continua com as mesmas pessoas: quem entrou depois no
    grupo não entra sozinho.
    """
    expense = _lock_expense(session, access, expense_id)
    participants = participants_of(session, access.group_id)
    _check_members(participants, paid_by_id, split_between_ids)
    _check_version(expense, version)

    if split_between_ids is None:
        chosen = {share.participant_id for share in expense.share_rows}
    else:
        chosen = set(split_between_ids)

    # As partes novas repetem a chave primária das antigas: apaga e envia ao banco antes.
    expense.share_rows.clear()
    session.flush()
    expense.share_rows.extend(_new_shares(participants, chosen, amount_cents))

    expense.description = description
    expense.amount_cents = amount_cents
    expense.paid_by_id = paid_by_id
    expense.version += 1
    session.commit()
    return expense


def delete_expense(
    session: Session, access: GroupAccess, expense_id: uuid.UUID, *, version: int
) -> None:
    """Apaga as partes e a despesa na mesma transação."""
    expense = _lock_expense(session, access, expense_id)
    _check_version(expense, version)
    session.delete(expense)  # a cascata do relacionamento apaga as partes primeiro
    session.commit()


def list_expenses(session: Session, access: GroupAccess) -> Sequence[Expense]:
    """Da mais nova para a mais antiga; empate por `id`. As partes vêm junto."""
    # Totais e partes vêm em consultas separadas: precisam ser da mesma versão.
    use_single_snapshot(session)
    access.find(session)
    query = _with_shares(
        select(Expense)
        .where(Expense.group_id == access.group_id)
        .order_by(Expense.created_at.desc(), Expense.id)
    )
    return session.scalars(query).all()


def _with_shares(query: Select) -> Select:
    return query.options(selectinload(Expense.share_rows).joinedload(ExpenseShare.participant))


def _lock_expense(session: Session, access: GroupAccess, expense_id: uuid.UUID) -> Expense:
    """Busca a despesa do grupo e bloqueia a linha até o fim da transação.

    A ordem é sempre grupo e depois despesa.

    Quem chega depois espera aqui e então vê o resultado de quem chegou antes: a versão nova,
    ou nenhuma linha, se a despesa foi excluída.
    """
    access.find(session, GroupLock.SHARED)
    query = _with_shares(
        select(Expense)
        .where(Expense.id == expense_id, Expense.group_id == access.group_id)
        .with_for_update()
    )
    expense = session.scalar(query)
    if expense is None:
        raise ExpenseNotFoundError
    return expense


def _check_version(expense: Expense, version: int) -> None:
    if expense.version != version:
        raise ExpenseChangedError


def _ids(participants: Sequence[Participant]) -> set[uuid.UUID]:
    return {participant.id for participant in participants}


def _check_members(
    participants: Sequence[Participant],
    paid_by_id: uuid.UUID,
    split_between_ids: Sequence[uuid.UUID] | None,
) -> None:
    members = _ids(participants)
    outside = []
    if paid_by_id not in members:
        outside.append("paid_by_id")
    if split_between_ids is not None and not members.issuperset(split_between_ids):
        outside.append("split_between_ids")
    if outside:
        raise NotInGroupError(outside)


def _new_shares(
    participants: Sequence[Participant], chosen: Collection[uuid.UUID], amount_cents: int
) -> list[ExpenseShare]:
    """As partes das pessoas escolhidas. A ordem é a do grupo, não a da requisição."""
    people = [participant for participant in participants if participant.id in chosen]
    amounts = split_evenly(amount_cents, len(people))
    return [
        ExpenseShare(participant=person, share_cents=share)
        for person, share in zip(people, amounts, strict=True)
    ]

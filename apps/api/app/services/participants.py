import uuid
from collections.abc import Sequence

from sqlalchemy import exists, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import (
    ParticipantInUseError,
    ParticipantNameTakenError,
    ParticipantNotFoundError,
    violated_constraint,
)
from app.models import UNIQUE_NAME_INDEX, Expense, ExpenseShare, Participant, Payment
from app.services.access import GroupAccess, GroupLock


def add_participant(session: Session, access: GroupAccess, name: str) -> Participant:
    access.find(session, GroupLock.SHARED)
    participant = Participant(group_id=access.group_id, name=name)
    session.add(participant)
    _commit_name(session)
    return participant


def update_participant(
    session: Session, access: GroupAccess, participant_id: uuid.UUID, name: str
) -> Participant:
    """Muda só o nome: a ordem de inclusão e as partes das despesas continuam iguais."""
    access.require_owner(session, GroupLock.SHARED)
    participant = _get_participant(session, access.group_id, participant_id)
    participant.name = name
    _commit_name(session)
    return participant


def delete_participant(session: Session, access: GroupAccess, participant_id: uuid.UUID) -> None:
    """Apaga quem não aparece em despesa nem em pagamento, mesmo desfeito (ADR 0011).

    O grupo fica bloqueado: nenhuma despesa ou pagamento passa a citar a pessoa entre a
    conferência e a exclusão.
    """
    access.require_owner(session, GroupLock.EXCLUSIVE)
    participant = _get_participant(session, access.group_id, participant_id)
    in_use = session.scalar(
        select(
            or_(
                exists().where(Expense.paid_by_id == participant_id),
                exists().where(ExpenseShare.participant_id == participant_id),
                exists().where(
                    or_(
                        Payment.from_participant_id == participant_id,
                        Payment.to_participant_id == participant_id,
                    )
                ),
            )
        )
    )
    if in_use:
        raise ParticipantInUseError
    session.delete(participant)
    session.commit()


def list_participants(session: Session, access: GroupAccess) -> Sequence[Participant]:
    access.find(session)
    return participants_of(session, access.group_id)


def participants_of(session: Session, group_id: uuid.UUID) -> Sequence[Participant]:
    """Na ordem de inclusão; empate por `id`. Quem chama já conferiu o acesso ao grupo."""
    query = (
        select(Participant)
        .where(Participant.group_id == group_id)
        .order_by(Participant.created_at, Participant.id)
    )
    return session.scalars(query).all()


def _get_participant(
    session: Session, group_id: uuid.UUID, participant_id: uuid.UUID
) -> Participant:
    participant = session.scalar(
        select(Participant).where(
            Participant.id == participant_id, Participant.group_id == group_id
        )
    )
    if participant is None:
        raise ParticipantNotFoundError
    return participant


def _commit_name(session: Session) -> None:
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        # Só a violação do índice de nome vira 409; qualquer outra é falha inesperada.
        if violated_constraint(error) == UNIQUE_NAME_INDEX:
            raise ParticipantNameTakenError from None
        raise

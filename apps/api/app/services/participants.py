import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import ParticipantNameTakenError, violated_constraint
from app.models import UNIQUE_NAME_INDEX, Participant
from app.services.access import GroupAccess


def add_participant(session: Session, access: GroupAccess, name: str) -> Participant:
    access.find(session)
    participant = Participant(group_id=access.group_id, name=name)
    session.add(participant)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        # Só a violação do índice de nome vira 409; qualquer outra é falha inesperada.
        if violated_constraint(error) == UNIQUE_NAME_INDEX:
            raise ParticipantNameTakenError from None
        raise
    return participant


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

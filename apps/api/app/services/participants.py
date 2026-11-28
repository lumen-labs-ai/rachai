import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import ParticipantNameTakenError
from app.models import UNIQUE_NAME_INDEX, Participant
from app.services.groups import get_group


def add_participant(session: Session, group_id: uuid.UUID, name: str) -> Participant:
    get_group(session, group_id)
    participant = Participant(group_id=group_id, name=name)
    session.add(participant)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        # Só a violação do índice de nome vira 409; qualquer outra é falha inesperada.
        diagnostics = getattr(error.orig, "diag", None)
        if getattr(diagnostics, "constraint_name", None) == UNIQUE_NAME_INDEX:
            raise ParticipantNameTakenError from None
        raise
    return participant


def list_participants(session: Session, group_id: uuid.UUID) -> Sequence[Participant]:
    """Na ordem de inclusão; empate por `id`."""
    get_group(session, group_id)
    query = (
        select(Participant)
        .where(Participant.group_id == group_id)
        .order_by(Participant.created_at, Participant.id)
    )
    return session.scalars(query).all()

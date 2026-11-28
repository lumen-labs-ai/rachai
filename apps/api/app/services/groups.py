import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.errors import GroupNotFoundError
from app.models import Group


def create_group(session: Session, name: str) -> Group:
    group = Group(name=name)
    session.add(group)
    session.commit()
    return group


def list_groups(session: Session) -> Sequence[Group]:
    """Do mais novo para o mais antigo; empate por `id`."""
    return session.scalars(select(Group).order_by(Group.created_at.desc(), Group.id)).all()


def get_group(session: Session, group_id: uuid.UUID) -> Group:
    group = session.get(Group, group_id)
    if group is None:
        raise GroupNotFoundError
    return group

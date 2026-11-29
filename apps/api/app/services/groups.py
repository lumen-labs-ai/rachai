import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import OWNER, Group, GroupMember


@dataclass(frozen=True)
class GroupWithRole:
    """Um grupo visto por uma conta."""

    id: uuid.UUID
    name: str
    created_at: datetime
    role: str


def create_group(session: Session, name: str, owner_id: uuid.UUID) -> GroupWithRole:
    """Grava o grupo e o dono na mesma transação."""
    group = Group(name=name)
    session.add(group)
    session.flush()
    session.add(GroupMember(group_id=group.id, user_id=owner_id, role=OWNER))
    session.commit()
    return GroupWithRole(group.id, group.name, group.created_at, OWNER)


def list_groups(session: Session, user_id: uuid.UUID) -> list[GroupWithRole]:
    """Os grupos da conta, do mais novo para o mais antigo; empate por `id`."""
    query = (
        select(Group.id, Group.name, Group.created_at, GroupMember.role)
        .join(GroupMember, GroupMember.group_id == Group.id)
        .where(GroupMember.user_id == user_id)
        .order_by(Group.created_at.desc(), Group.id)
    )
    return [GroupWithRole(*row) for row in session.execute(query)]

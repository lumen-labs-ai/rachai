import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import (
    AlreadyMemberError,
    MemberNotFoundError,
    OwnerCannotLeaveError,
    OwnerRequiredError,
    UserNotFoundError,
    violated_constraint,
)
from app.models import MEMBER, MEMBER_PRIMARY_KEY, OWNER, GroupMember, User
from app.services.access import GroupAccess, GroupLock
from app.services.accounts import find_user_by_email
from app.services.rate_limit import ADD_MEMBER_BY_ACCOUNT, limiter


@dataclass(frozen=True)
class Member:
    user_id: uuid.UUID
    email: str
    role: str
    created_at: datetime


def list_members(session: Session, access: GroupAccess) -> list[Member]:
    """O dono primeiro; depois os membros por ordem de entrada, com empate por `user_id`."""
    access.find(session)
    query = (
        select(GroupMember.user_id, User.email, GroupMember.role, GroupMember.created_at)
        .join(User, User.id == GroupMember.user_id)
        .where(GroupMember.group_id == access.group_id)
        .order_by(GroupMember.role != OWNER, GroupMember.created_at, GroupMember.user_id)
    )
    return [Member(*row) for row in session.execute(query)]


def add_member(session: Session, access: GroupAccess, email: str) -> Member:
    access.require_owner(session, GroupLock.SHARED)
    # Toda tentativa do dono conta: a resposta mostra se um e-mail tem conta.
    limiter.count((("add-member", access.user_id), ADD_MEMBER_BY_ACCOUNT))
    user = find_user_by_email(session, email)
    if user is None:
        raise UserNotFoundError
    membership = GroupMember(group_id=access.group_id, user_id=user.id, role=MEMBER)
    session.add(membership)
    address = user.email
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        if violated_constraint(error) == MEMBER_PRIMARY_KEY:
            raise AlreadyMemberError from None
        raise
    return Member(membership.user_id, address, membership.role, membership.created_at)


def remove_member(session: Session, access: GroupAccess, user_id: uuid.UUID) -> None:
    """O dono remove qualquer membro; um membro remove a si mesmo."""
    _, role = access.find(session, GroupLock.SHARED)
    if role != OWNER and user_id != access.user_id:
        raise OwnerRequiredError
    membership = session.get(GroupMember, (access.group_id, user_id), with_for_update=True)
    if membership is None:
        raise MemberNotFoundError
    if membership.role == OWNER:
        raise OwnerCannotLeaveError
    session.delete(membership)
    session.commit()

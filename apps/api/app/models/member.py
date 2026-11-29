import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

OWNER = "owner"
MEMBER = "member"
MEMBER_PRIMARY_KEY = "pk_group_members"


class GroupMember(Base):
    """O acesso de uma conta a um grupo (ADR 0009). Não tem ligação com participantes."""

    __tablename__ = "group_members"
    __table_args__ = (
        CheckConstraint("role IN ('owner', 'member')", name="role"),
        # No máximo um dono por grupo.
        Index(
            "uq_group_members_owner",
            "group_id",
            unique=True,
            postgresql_where=text("role = 'owner'"),
        ),
        Index("ix_group_members_user_id", "user_id"),
    )

    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.id"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    role: Mapped[str] = mapped_column(String(6))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

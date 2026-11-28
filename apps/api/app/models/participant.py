import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

PARTICIPANT_NAME_MAX_LENGTH = 50
UNIQUE_NAME_INDEX = "uq_participants_group_id_lower_name"


class Participant(Base):
    __tablename__ = "participants"
    __table_args__ = (CheckConstraint("name <> ''", name="name_not_empty"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.id"))
    name: Mapped[str] = mapped_column(String(PARTICIPANT_NAME_MAX_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


# Quem garante o nome único no grupo é o banco, inclusive com requisições simultâneas.
Index(UNIQUE_NAME_INDEX, Participant.group_id, func.lower(Participant.name), unique=True)

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

GROUP_NAME_MAX_LENGTH = 80


class Group(Base):
    __tablename__ = "groups"
    __table_args__ = (CheckConstraint("name <> ''", name="name_not_empty"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(GROUP_NAME_MAX_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Exclusão lógica (ADR 0011): preenchido, o grupo é tratado como inexistente.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

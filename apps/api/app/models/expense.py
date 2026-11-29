import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base
from app.models.participant import Participant

DESCRIPTION_MAX_LENGTH = 100
AMOUNT_MIN_CENTS = 1
AMOUNT_MAX_CENTS = 100_000_000  # R$ 1.000.000,00


class ExpenseShare(Base):
    """A parte de uma pessoa, gravada na criação e a cada edição (ADRs 0004 e 0006)."""

    __tablename__ = "expense_shares"
    __table_args__ = (CheckConstraint("share_cents >= 0", name="share_cents_not_negative"),)

    expense_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("expenses.id"), primary_key=True)
    participant_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("participants.id"), primary_key=True
    )
    share_cents: Mapped[int] = mapped_column(BigInteger)

    # `raise`: quem consulta precisa carregar junto, para não fazer uma consulta por linha.
    participant: Mapped[Participant] = relationship(lazy="raise")


class Expense(Base):
    __tablename__ = "expenses"
    __table_args__ = (
        CheckConstraint("description <> ''", name="description_not_empty"),
        CheckConstraint(
            f"amount_cents BETWEEN {AMOUNT_MIN_CENTS} AND {AMOUNT_MAX_CENTS}",
            name="amount_cents_range",
        ),
        CheckConstraint("version >= 1", name="version_positive"),
        Index("ix_expenses_group_id_created_at", "group_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.id"))
    paid_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("participants.id"))
    description: Mapped[str] = mapped_column(String(DESCRIPTION_MAX_LENGTH))
    amount_cents: Mapped[int] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    # Começa em 1 e sobe a cada edição (ADR 0006).
    version: Mapped[int] = mapped_column(Integer, default=1, server_default=text("1"))

    # `delete-orphan`: parte retirada da lista, ou de uma despesa excluída, é apagada.
    share_rows: Mapped[list[ExpenseShare]] = relationship(
        lazy="raise", cascade="all, delete-orphan"
    )

    @property
    def shares(self) -> list[ExpenseShare]:
        """As partes na ordem de inclusão das pessoas no grupo (`created_at`, depois `id`)."""
        return sorted(
            self.share_rows,
            key=lambda share: (share.participant.created_at, share.participant.id),
        )

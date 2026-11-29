import uuid
from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base
from app.models.expense import AMOUNT_MAX_CENTS, AMOUNT_MIN_CENTS


class Payment(Base):
    """Um participante pagou outro por fora do Rachaí (ADR 0010). Nunca é apagado."""

    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint(
            f"amount_cents BETWEEN {AMOUNT_MIN_CENTS} AND {AMOUNT_MAX_CENTS}",
            name="amount_cents_range",
        ),
        CheckConstraint("from_participant_id <> to_participant_id", name="different_participants"),
        Index("ix_payments_group_id_created_at", "group_id", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("groups.id"))
    from_participant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("participants.id"))
    to_participant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("participants.id"))
    amount_cents: Mapped[int] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Preenchido quando o pagamento é desfeito; vazio, ele conta nos saldos.
    canceled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

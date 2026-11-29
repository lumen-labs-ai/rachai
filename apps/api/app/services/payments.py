"""Pagamentos entre participantes (ADR 0010). Nenhum dinheiro é movido."""

import uuid
from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clock import utcnow
from app.errors import NotInGroupError, PaymentExceedsBalanceError, PaymentNotFoundError
from app.models import Payment
from app.services.access import GroupAccess, GroupLock
from app.services.balances import balances_of


def list_payments(session: Session, access: GroupAccess) -> Sequence[Payment]:
    """Inclusive os desfeitos; do mais novo para o mais antigo, com empate por `id`."""
    access.find(session)
    query = (
        select(Payment)
        .where(Payment.group_id == access.group_id)
        .order_by(Payment.created_at.desc(), Payment.id)
    )
    return session.scalars(query).all()


def create_payment(
    session: Session,
    access: GroupAccess,
    *,
    from_participant_id: uuid.UUID,
    to_participant_id: uuid.UUID,
    amount_cents: int,
) -> Payment:
    """Registra o pagamento, se couber no que um deve e no que o outro tem a receber.

    O grupo fica bloqueado: nenhuma outra escrita muda os saldos entre a conferência e a
    gravação, e o segundo de dois registros simultâneos já enxerga o primeiro.
    """
    access.find(session, GroupLock.EXCLUSIVE)
    balances = {
        item.participant_id: item.balance_cents for item in balances_of(session, access.group_id)
    }

    outside = [
        field
        for field, participant_id in (
            ("from_participant_id", from_participant_id),
            ("to_participant_id", to_participant_id),
        )
        if participant_id not in balances
    ]
    if outside:
        raise NotInGroupError(outside)
    owed = -balances[from_participant_id]
    to_receive = balances[to_participant_id]
    if amount_cents > owed or amount_cents > to_receive:
        raise PaymentExceedsBalanceError

    payment = Payment(
        group_id=access.group_id,
        from_participant_id=from_participant_id,
        to_participant_id=to_participant_id,
        amount_cents=amount_cents,
        canceled_at=None,
    )
    session.add(payment)
    session.commit()
    return payment


def cancel_payment(session: Session, access: GroupAccess, payment_id: uuid.UUID) -> Payment:
    """Desfaz o pagamento. Repetir não muda nada, nem a data em que foi desfeito."""
    access.find(session, GroupLock.SHARED)
    # A linha bloqueada faz o segundo de dois pedidos simultâneos ver o primeiro.
    payment = session.scalar(
        select(Payment)
        .where(Payment.id == payment_id, Payment.group_id == access.group_id)
        .with_for_update()
    )
    if payment is None:
        raise PaymentNotFoundError
    if payment.canceled_at is None:
        payment.canceled_at = utcnow()
    session.commit()
    return payment

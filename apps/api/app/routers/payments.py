import uuid

from fastapi import APIRouter

from app.routers.common import GroupAccessDep, SessionDep, error_docs
from app.schemas.payment import PaymentCreate, PaymentList, PaymentRead
from app.services import payments as service

router = APIRouter(prefix="/groups/{group_id}/payments", tags=["payments"])


@router.get("", response_model=PaymentList, responses=error_docs(400, 401, 404))
def list_payments(access: GroupAccessDep, session: SessionDep):
    return {"items": service.list_payments(session, access)}


@router.post(
    "",
    status_code=201,
    response_model=PaymentRead,
    responses=error_docs(400, 401, 403, 404, 409, 413),
)
def create_payment(access: GroupAccessDep, payload: PaymentCreate, session: SessionDep):
    return service.create_payment(
        session,
        access,
        from_participant_id=payload.from_participant_id,
        to_participant_id=payload.to_participant_id,
        amount_cents=payload.amount_cents,
    )


@router.post(
    "/{payment_id}/cancel", response_model=PaymentRead, responses=error_docs(400, 401, 403, 404)
)
def cancel_payment(access: GroupAccessDep, payment_id: uuid.UUID, session: SessionDep):
    return service.cancel_payment(session, access, payment_id)

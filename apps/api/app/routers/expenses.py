import uuid

from fastapi import APIRouter

from app.routers.common import SessionDep, error_docs
from app.schemas.expense import ExpenseCreate, ExpenseList, ExpenseRead
from app.services import expenses as service

router = APIRouter(prefix="/groups/{group_id}/expenses", tags=["expenses"])


@router.post("", status_code=201, response_model=ExpenseRead, responses=error_docs(400, 404))
def create_expense(group_id: uuid.UUID, payload: ExpenseCreate, session: SessionDep):
    return service.create_expense(
        session,
        group_id,
        description=payload.description,
        amount_cents=payload.amount_cents,
        paid_by_id=payload.paid_by_id,
        split_between_ids=payload.split_between_ids,
    )


@router.get("", response_model=ExpenseList, responses=error_docs(400, 404))
def list_expenses(group_id: uuid.UUID, session: SessionDep):
    return {"items": service.list_expenses(session, group_id)}

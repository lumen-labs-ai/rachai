import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.routers.common import GroupAccessDep, SessionDep, error_docs
from app.schemas.expense import (
    ExpenseCreate,
    ExpenseList,
    ExpenseRead,
    ExpenseUpdate,
    VersionParam,
)
from app.services import expenses as service

router = APIRouter(prefix="/groups/{group_id}/expenses", tags=["expenses"])


@router.post(
    "", status_code=201, response_model=ExpenseRead, responses=error_docs(400, 401, 403, 404, 413)
)
def create_expense(access: GroupAccessDep, payload: ExpenseCreate, session: SessionDep):
    return service.create_expense(
        session,
        access,
        description=payload.description,
        amount_cents=payload.amount_cents,
        paid_by_id=payload.paid_by_id,
        split_between_ids=payload.split_between_ids,
    )


@router.get("", response_model=ExpenseList, responses=error_docs(400, 401, 404))
def list_expenses(access: GroupAccessDep, session: SessionDep):
    return {"items": service.list_expenses(session, access)}


@router.put(
    "/{expense_id}",
    response_model=ExpenseRead,
    responses=error_docs(400, 401, 403, 404, 409, 413),
)
def update_expense(
    access: GroupAccessDep, expense_id: uuid.UUID, payload: ExpenseUpdate, session: SessionDep
):
    return service.update_expense(
        session,
        access,
        expense_id,
        description=payload.description,
        amount_cents=payload.amount_cents,
        paid_by_id=payload.paid_by_id,
        split_between_ids=payload.split_between_ids,
        version=payload.version,
    )


@router.delete(
    "/{expense_id}",
    status_code=204,
    response_class=Response,
    responses=error_docs(400, 401, 403, 404, 409),
)
def delete_expense(
    access: GroupAccessDep,
    expense_id: uuid.UUID,
    version: Annotated[VersionParam, Query()],
    session: SessionDep,
) -> None:
    service.delete_expense(session, access, expense_id, version=version)

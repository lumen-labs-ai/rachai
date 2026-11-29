from fastapi import APIRouter

from app.routers.common import GroupAccessDep, SessionDep, error_docs
from app.schemas.balance import BalancesRead
from app.services import balances as service

router = APIRouter(prefix="/groups/{group_id}/balances", tags=["balances"])


@router.get("", response_model=BalancesRead, responses=error_docs(400, 401, 404))
def get_balances(access: GroupAccessDep, session: SessionDep):
    return service.get_balances(session, access)

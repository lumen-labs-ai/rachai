from fastapi import APIRouter

from app.routers.common import CurrentUser, SessionDep, error_docs
from app.schemas.group import GroupCreate, GroupList, GroupRead
from app.services import groups as service

router = APIRouter(prefix="/groups", tags=["groups"])


@router.post(
    "", status_code=201, response_model=GroupRead, responses=error_docs(400, 401, 403, 413)
)
def create_group(user: CurrentUser, payload: GroupCreate, session: SessionDep):
    return service.create_group(session, payload.name, owner_id=user.id)


@router.get("", response_model=GroupList, responses=error_docs(401))
def list_groups(user: CurrentUser, session: SessionDep):
    return {"items": service.list_groups(session, user.id)}

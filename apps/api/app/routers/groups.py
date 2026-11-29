from fastapi import APIRouter, Response

from app.routers.common import CurrentUser, GroupAccessDep, SessionDep, error_docs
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


@router.put("/{group_id}", response_model=GroupRead, responses=error_docs(400, 401, 403, 404, 413))
def rename_group(access: GroupAccessDep, payload: GroupCreate, session: SessionDep):
    return service.rename_group(session, access, payload.name)


@router.delete(
    "/{group_id}",
    status_code=204,
    response_class=Response,
    responses=error_docs(400, 401, 403, 404),
)
def delete_group(access: GroupAccessDep, session: SessionDep) -> None:
    service.delete_group(session, access)

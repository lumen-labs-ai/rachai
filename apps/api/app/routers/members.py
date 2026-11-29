import uuid

from fastapi import APIRouter, Response

from app.routers.common import GroupAccessDep, SessionDep, error_docs
from app.schemas.auth import MemberCreate, MemberList, MemberRead
from app.services import members as service

router = APIRouter(prefix="/groups/{group_id}/members", tags=["members"])


@router.get("", response_model=MemberList, responses=error_docs(400, 401, 404))
def list_members(access: GroupAccessDep, session: SessionDep):
    return {"items": service.list_members(session, access)}


@router.post(
    "",
    status_code=201,
    response_model=MemberRead,
    responses=error_docs(400, 401, 403, 404, 409, 413, 429),
)
def add_member(access: GroupAccessDep, payload: MemberCreate, session: SessionDep):
    return service.add_member(session, access, payload.email)


@router.delete(
    "/{user_id}",
    status_code=204,
    response_class=Response,
    responses=error_docs(400, 401, 403, 404, 409),
)
def remove_member(access: GroupAccessDep, user_id: uuid.UUID, session: SessionDep) -> None:
    service.remove_member(session, access, user_id)

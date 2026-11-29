from fastapi import APIRouter

from app.routers.common import SessionDep, error_docs
from app.schemas.group import GroupCreate, GroupList, GroupRead
from app.services import groups as service

router = APIRouter(prefix="/groups", tags=["groups"])


@router.post("", status_code=201, response_model=GroupRead, responses=error_docs(400, 413))
def create_group(payload: GroupCreate, session: SessionDep):
    return service.create_group(session, payload.name)


@router.get("", response_model=GroupList)
def list_groups(session: SessionDep):
    return {"items": service.list_groups(session)}

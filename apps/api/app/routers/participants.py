import uuid

from fastapi import APIRouter

from app.routers.common import SessionDep, error_docs
from app.schemas.participant import ParticipantCreate, ParticipantList, ParticipantRead
from app.services import participants as service

router = APIRouter(prefix="/groups/{group_id}/participants", tags=["participants"])


@router.post(
    "", status_code=201, response_model=ParticipantRead, responses=error_docs(400, 404, 409, 413)
)
def add_participant(group_id: uuid.UUID, payload: ParticipantCreate, session: SessionDep):
    return service.add_participant(session, group_id, payload.name)


@router.get("", response_model=ParticipantList, responses=error_docs(400, 404))
def list_participants(group_id: uuid.UUID, session: SessionDep):
    return {"items": service.list_participants(session, group_id)}

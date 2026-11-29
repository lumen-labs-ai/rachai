import uuid

from fastapi import APIRouter, Response

from app.routers.common import GroupAccessDep, SessionDep, error_docs
from app.schemas.participant import ParticipantCreate, ParticipantList, ParticipantRead
from app.services import participants as service

router = APIRouter(prefix="/groups/{group_id}/participants", tags=["participants"])


@router.post(
    "",
    status_code=201,
    response_model=ParticipantRead,
    responses=error_docs(400, 401, 403, 404, 409, 413),
)
def add_participant(access: GroupAccessDep, payload: ParticipantCreate, session: SessionDep):
    return service.add_participant(session, access, payload.name)


@router.get("", response_model=ParticipantList, responses=error_docs(400, 401, 404))
def list_participants(access: GroupAccessDep, session: SessionDep):
    return {"items": service.list_participants(session, access)}


@router.put(
    "/{participant_id}",
    response_model=ParticipantRead,
    responses=error_docs(400, 401, 403, 404, 409, 413),
)
def update_participant(
    access: GroupAccessDep,
    participant_id: uuid.UUID,
    payload: ParticipantCreate,
    session: SessionDep,
):
    return service.update_participant(session, access, participant_id, payload.name)


@router.delete(
    "/{participant_id}",
    status_code=204,
    response_class=Response,
    responses=error_docs(400, 401, 403, 404, 409),
)
def delete_participant(
    access: GroupAccessDep, participant_id: uuid.UUID, session: SessionDep
) -> None:
    service.delete_participant(session, access, participant_id)

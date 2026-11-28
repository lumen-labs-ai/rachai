import uuid
from functools import partial
from typing import Annotated

from pydantic import BeforeValidator

from app.models import PARTICIPANT_NAME_MAX_LENGTH
from app.schemas.common import RequestModel, ResponseModel, UtcDatetime
from app.schemas.names import normalize_name

ParticipantName = Annotated[
    str, BeforeValidator(partial(normalize_name, max_length=PARTICIPANT_NAME_MAX_LENGTH))
]


class ParticipantCreate(RequestModel):
    name: ParticipantName


class ParticipantRead(ResponseModel):
    id: uuid.UUID
    group_id: uuid.UUID
    name: str
    created_at: UtcDatetime


class ParticipantList(ResponseModel):
    items: list[ParticipantRead]

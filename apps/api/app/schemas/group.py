import uuid
from functools import partial
from typing import Annotated

from pydantic import BeforeValidator

from app.models import GROUP_NAME_MAX_LENGTH
from app.schemas.common import RequestModel, ResponseModel, UtcDatetime
from app.schemas.names import normalize_name

GroupName = Annotated[
    str, BeforeValidator(partial(normalize_name, max_length=GROUP_NAME_MAX_LENGTH))
]


class GroupCreate(RequestModel):
    name: GroupName


class GroupRead(ResponseModel):
    id: uuid.UUID
    name: str
    created_at: UtcDatetime
    role: str  # o papel da conta que pediu


class GroupList(ResponseModel):
    items: list[GroupRead]

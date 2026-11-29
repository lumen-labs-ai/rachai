"""Pagamentos (docs/api.md, "Pagamentos")."""

import uuid
from functools import partial
from typing import Annotated

from pydantic import BeforeValidator, ValidationInfo, field_validator
from pydantic_core import PydanticCustomError

from app.schemas.common import RequestModel, ResponseModel, UtcDatetime
from app.schemas.expense import AmountCents, required_uuid

PayerId = Annotated[
    uuid.UUID, BeforeValidator(partial(required_uuid, missing="Informe quem pagou."))
]
ReceiverId = Annotated[
    uuid.UUID, BeforeValidator(partial(required_uuid, missing="Informe quem recebeu."))
]


class PaymentCreate(RequestModel):
    from_participant_id: PayerId
    to_participant_id: ReceiverId
    amount_cents: AmountCents

    @field_validator("to_participant_id")
    @classmethod
    def _someone_else(cls, value: uuid.UUID, info: ValidationInfo) -> uuid.UUID:
        # `data` só tem o pagador se o identificador dele for válido.
        if value == info.data.get("from_participant_id"):
            raise PydanticCustomError(
                "same_participant", "Quem paga e quem recebe precisam ser pessoas diferentes."
            )
        return value


class PaymentRead(ResponseModel):
    id: uuid.UUID
    group_id: uuid.UUID
    from_participant_id: uuid.UUID
    to_participant_id: uuid.UUID
    amount_cents: int
    created_at: UtcDatetime
    canceled_at: UtcDatetime | None


class PaymentList(ResponseModel):
    items: list[PaymentRead]

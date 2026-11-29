import uuid

from app.schemas.common import ResponseModel


class BalanceRead(ResponseModel):
    participant_id: uuid.UUID
    paid_cents: int
    share_cents: int
    sent_cents: int
    received_cents: int
    balance_cents: int


class TransferRead(ResponseModel):
    from_participant_id: uuid.UUID
    to_participant_id: uuid.UUID
    amount_cents: int


class BalancesRead(ResponseModel):
    balances: list[BalanceRead]
    transfers: list[TransferRead]

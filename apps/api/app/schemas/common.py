from datetime import UTC, datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict

# O banco devolve o horário no fuso da conexão; a API responde sempre em UTC.
UtcDatetime = Annotated[datetime, AfterValidator(lambda value: value.astimezone(UTC))]


class RequestModel(BaseModel):
    """Base das requisições: campo desconhecido é erro."""

    model_config = ConfigDict(extra="forbid")


class ResponseModel(BaseModel):
    """Base das respostas: pode ser montada a partir de um modelo do banco."""

    model_config = ConfigDict(from_attributes=True)

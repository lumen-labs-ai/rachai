"""Despesas (docs/api.md, "Regras para despesas")."""

import re
import uuid
from functools import partial
from typing import Annotated

from pydantic import BeforeValidator, Field, TypeAdapter, ValidationError
from pydantic.json_schema import SkipJsonSchema
from pydantic_core import PydanticCustomError

from app.models import AMOUNT_MAX_CENTS, AMOUNT_MIN_CENTS, DESCRIPTION_MAX_LENGTH
from app.schemas.common import RequestModel, ResponseModel, UtcDatetime
from app.schemas.names import normalize_name

SPLIT_MAX_ITEMS = 500
VERSION_MIN = 1
VERSION_MAX = 2_147_483_647  # o maior `integer` do PostgreSQL

_UUID = TypeAdapter(uuid.UUID)
_INTEGER_TEXT = re.compile(r"-?[0-9]+")


def _amount(value: object) -> int:
    if value is None:
        raise PydanticCustomError("required", "Informe o valor.")
    # `type`, e não `isinstance`: `true` é um `int` para o Python. `12.0` e "12" também não valem.
    if type(value) is not int:
        raise PydanticCustomError(
            "invalid_type", "O valor precisa ser um número inteiro de centavos."
        )
    if not AMOUNT_MIN_CENTS <= value <= AMOUNT_MAX_CENTS:
        raise PydanticCustomError(
            "out_of_range", "O valor precisa ir de R$ 0,01 a R$ 1.000.000,00."
        )
    return value


def _parse_uuid(value: object) -> uuid.UUID:
    if not isinstance(value, str):
        raise PydanticCustomError("invalid_type", "O identificador precisa ser um texto.")
    try:
        return _UUID.validate_python(value)
    except ValidationError:
        raise PydanticCustomError(
            "invalid_format", "O identificador precisa ser um UUID."
        ) from None


def required_uuid(value: object, missing: str) -> uuid.UUID:
    """Identificador obrigatório no corpo. `missing` é a mensagem quando não vem."""
    if value is None or (isinstance(value, str) and not value.strip()):
        raise PydanticCustomError("required", missing)
    return _parse_uuid(value)


def _split_between(value: object) -> list[uuid.UUID]:
    """Confere na ordem do contrato e devolve só o primeiro erro.

    Só roda quando o campo é enviado: ausente significa dividir com todos.
    """
    if value is None:
        raise PydanticCustomError("required", "Escolha entre quem dividir.")
    if not isinstance(value, list):
        raise PydanticCustomError("invalid_type", "A divisão precisa ser uma lista.")
    if not value:
        raise PydanticCustomError("required", "Escolha entre quem dividir.")
    if len(value) > SPLIT_MAX_ITEMS:
        raise PydanticCustomError(
            "too_long", f"A divisão pode ter no máximo {SPLIT_MAX_ITEMS} pessoas."
        )
    ids = [_parse_uuid(item) for item in value]
    if len(set(ids)) != len(ids):  # compara os UUIDs, não o texto: maiúsculas não diferenciam
        raise PydanticCustomError("duplicate", "A divisão tem pessoas repetidas.")
    return ids


def _invalid_version_type() -> PydanticCustomError:
    return PydanticCustomError("invalid_type", "A versão precisa ser um número inteiro.")


def _version(value: object) -> int:
    """`version` no corpo: inteiro em JSON."""
    if value is None:
        raise PydanticCustomError("required", "Informe a versão da despesa.")
    if type(value) is not int:
        raise _invalid_version_type()
    if not VERSION_MIN <= value <= VERSION_MAX:
        raise PydanticCustomError(
            "out_of_range", f"A versão precisa ir de {VERSION_MIN} a {VERSION_MAX}."
        )
    return value


def _version_text(value: object) -> int:
    """`version` na consulta: chega como texto, só com dígitos e sinal."""
    if not isinstance(value, str) or not _INTEGER_TEXT.fullmatch(value):
        raise _invalid_version_type()
    # Um texto enorme nem chega a virar número: já está fora do intervalo.
    significant = value.lstrip("-").lstrip("0")
    if len(significant) > len(str(VERSION_MAX)):
        return _version(VERSION_MAX + 1)
    return _version(int(value))


_VERSION_DOCS = Field(json_schema_extra={"minimum": VERSION_MIN, "maximum": VERSION_MAX})
Version = Annotated[int, BeforeValidator(_version), _VERSION_DOCS]
VersionParam = Annotated[int, BeforeValidator(_version_text), _VERSION_DOCS]

ExpenseDescription = Annotated[
    str,
    BeforeValidator(
        partial(normalize_name, max_length=DESCRIPTION_MAX_LENGTH, subject="A descrição")
    ),
]
AmountCents = Annotated[
    int,
    BeforeValidator(_amount),
    Field(json_schema_extra={"minimum": AMOUNT_MIN_CENTS, "maximum": AMOUNT_MAX_CENTS}),
]
PaidById = Annotated[
    uuid.UUID, BeforeValidator(partial(required_uuid, missing="Informe quem pagou."))
]
SplitBetweenIds = Annotated[
    # `SkipJsonSchema`: `/docs` não oferece `null`, que a API recusa.
    list[uuid.UUID] | SkipJsonSchema[None],
    BeforeValidator(_split_between),
    Field(json_schema_extra={"minItems": 1, "maxItems": SPLIT_MAX_ITEMS, "uniqueItems": True}),
]


class ExpenseCreate(RequestModel):
    description: ExpenseDescription
    amount_cents: AmountCents
    paid_by_id: PaidById
    split_between_ids: SplitBetweenIds = None


class ExpenseUpdate(ExpenseCreate):
    """As regras da criação, mais a versão que a tela mostrou.

    Aqui, `split_between_ids` ausente mantém as pessoas que já estão na divisão.
    """

    version: Version


class ShareRead(ResponseModel):
    participant_id: uuid.UUID
    share_cents: int


class ExpenseRead(ResponseModel):
    id: uuid.UUID
    group_id: uuid.UUID
    description: str
    amount_cents: int
    paid_by_id: uuid.UUID
    shares: list[ShareRead]
    created_at: UtcDatetime
    version: int


class ExpenseList(ResponseModel):
    items: list[ExpenseRead]

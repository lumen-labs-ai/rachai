"""Contas e membros: e-mail e senha (docs/api.md, "Contas")."""

import re
import unicodedata
import uuid
from typing import Annotated

from pydantic import BeforeValidator, Field
from pydantic_core import PydanticCustomError

from app.models import EMAIL_MAX_LENGTH
from app.schemas.common import RequestModel, ResponseModel, UtcDatetime

PASSWORD_MIN_LENGTH = 15
PASSWORD_MAX_LENGTH = 128

_EMAIL = re.compile(r"[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+")


def clean_email(value: str) -> str:
    """Sem os espaços das pontas e em minúsculas.

    Só texto ASCII é convertido: o `lower()` transforma alguns caracteres de fora do ASCII
    em letras ASCII (como o sinal de kelvin em `k`), e um e-mail assim deve ser recusado.
    """
    stripped = value.strip()
    return stripped.lower() if stripped.isascii() else stripped


def is_valid_email(email: str) -> bool:
    """Confere um e-mail já limpo."""
    return len(email) <= EMAIL_MAX_LENGTH and _EMAIL.fullmatch(email) is not None


def _email_text(value: object) -> str:
    """O que vale para o e-mail em qualquer rota: texto, não vazio e até o limite."""
    if value is None:
        raise PydanticCustomError("required", "Informe o e-mail.")
    if not isinstance(value, str):
        raise PydanticCustomError("invalid_type", "O e-mail precisa ser um texto.")
    email = clean_email(value)
    if not email:
        raise PydanticCustomError("required", "Informe o e-mail.")
    if len(email) > EMAIL_MAX_LENGTH:
        raise PydanticCustomError(
            "too_long", f"O e-mail pode ter no máximo {EMAIL_MAX_LENGTH} caracteres."
        )
    return email


def _email(value: object) -> str:
    email = _email_text(value)
    if not is_valid_email(email):
        raise PydanticCustomError("invalid_format", "Informe um e-mail válido.")
    return email


def _password_text(value: object) -> str:
    """O que vale para a senha em qualquer rota. Ela não é aparada."""
    if value is None:
        raise PydanticCustomError("required", "Informe a senha.")
    if not isinstance(value, str):
        raise PydanticCustomError("invalid_type", "A senha precisa ser um texto.")
    password = unicodedata.normalize("NFC", value)
    if all(unicodedata.category(char) == "Zs" for char in password):  # vazia ou só espaços
        raise PydanticCustomError("required", "Informe a senha.")
    return password


def _check_password_maximum(password: str) -> None:
    if len(password) > PASSWORD_MAX_LENGTH:
        raise PydanticCustomError(
            "too_long", f"A senha pode ter no máximo {PASSWORD_MAX_LENGTH} caracteres."
        )


def _new_password(value: object) -> str:
    password = _password_text(value)
    if any(unicodedata.category(char) in ("Cc", "Cs") for char in password):
        raise PydanticCustomError("invalid_characters", "A senha tem caracteres não permitidos.")
    if len(password) < PASSWORD_MIN_LENGTH:
        raise PydanticCustomError(
            "too_short", f"A senha precisa ter pelo menos {PASSWORD_MIN_LENGTH} caracteres."
        )
    _check_password_maximum(password)
    return password


def _login_password(value: object) -> str:
    password = _password_text(value)
    _check_password_maximum(password)
    return password


Email = Annotated[
    str, BeforeValidator(_email), Field(json_schema_extra={"maxLength": EMAIL_MAX_LENGTH})
]
LoginEmail = Annotated[str, BeforeValidator(_email_text)]
NewPassword = Annotated[
    str,
    BeforeValidator(_new_password),
    Field(
        json_schema_extra={
            "format": "password",
            "minLength": PASSWORD_MIN_LENGTH,
            "maxLength": PASSWORD_MAX_LENGTH,
        }
    ),
]
LoginPassword = Annotated[
    str, BeforeValidator(_login_password), Field(json_schema_extra={"format": "password"})
]


class RegisterRequest(RequestModel):
    email: Email
    password: NewPassword


class LoginRequest(RequestModel):
    """Sem as regras do cadastro: o que não confere responde `401`, e não `400`."""

    email: LoginEmail
    password: LoginPassword


class MemberCreate(RequestModel):
    email: Email


class UserRead(ResponseModel):
    id: uuid.UUID
    email: str
    created_at: UtcDatetime


class MemberRead(ResponseModel):
    user_id: uuid.UUID
    email: str
    role: str
    created_at: UtcDatetime


class MemberList(ResponseModel):
    items: list[MemberRead]

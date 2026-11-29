"""Erros de domínio e conversão de qualquer erro para o formato de docs/api.md."""

import logging
import traceback
from collections.abc import Mapping, Sequence
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.schemas.errors import ErrorDetail, ErrorResponse, FieldError

logger = logging.getLogger("uvicorn.error")


class DomainError(Exception):
    status_code: int
    code: str
    message: str
    fields: Sequence[FieldError] = ()
    headers: Mapping[str, str] | None = None


def violated_constraint(error: IntegrityError) -> str | None:
    """O nome da restrição ou do índice do banco que recusou a gravação."""
    diagnostics = getattr(error.orig, "diag", None)
    return getattr(diagnostics, "constraint_name", None)


class NotAuthenticatedError(DomainError):
    status_code = 401
    code = "not_authenticated"
    message = "Entre na sua conta para continuar."


class InvalidCredentialsError(DomainError):
    status_code = 401
    code = "invalid_credentials"
    message = "E-mail ou senha incorretos."


class OwnerRequiredError(DomainError):
    status_code = 403
    code = "owner_required"
    message = "Só o dono do grupo pode fazer isso."


class UserNotFoundError(DomainError):
    status_code = 404
    code = "user_not_found"
    message = "Não encontramos conta com esse e-mail."


class MemberNotFoundError(DomainError):
    status_code = 404
    code = "member_not_found"
    message = "Essa pessoa não é membro do grupo."


class EmailTakenError(DomainError):
    status_code = 409
    code = "email_taken"
    message = "Já existe uma conta com esse e-mail."


class AlreadyMemberError(DomainError):
    status_code = 409
    code = "already_member"
    message = "Essa conta já tem acesso ao grupo."


class OwnerCannotLeaveError(DomainError):
    status_code = 409
    code = "owner_cannot_leave"
    message = "O dono não pode sair do grupo nem ser removido."


class TooManyAttemptsError(DomainError):
    status_code = 429
    code = "too_many_attempts"
    message = "Muitas tentativas. Aguarde e tente de novo."

    def __init__(self, retry_after: int) -> None:
        super().__init__(retry_after)
        self.retry_after = retry_after
        self.headers = {"Retry-After": str(retry_after)}


class NotInGroupError(DomainError):
    """O corpo cita quem não é participante do grupo. Só dá para saber depois do `404`."""

    status_code = 400
    code = "validation_error"
    message = "Dados inválidos."

    _FIELD_MESSAGES = {
        "paid_by_id": "Quem pagou precisa ser participante do grupo.",
        "split_between_ids": "Escolha somente participantes do grupo.",
        "from_participant_id": "Quem pagou precisa ser participante do grupo.",
        "to_participant_id": "Quem recebeu precisa ser participante do grupo.",
    }

    def __init__(self, field_names: Sequence[str]) -> None:
        super().__init__(*field_names)
        self.fields = [
            FieldError(field=name, code="not_in_group", message=self._FIELD_MESSAGES[name])
            for name in field_names
        ]


class GroupNotFoundError(DomainError):
    status_code = 404
    code = "group_not_found"
    message = "Grupo não encontrado."


class ExpenseNotFoundError(DomainError):
    status_code = 404
    code = "expense_not_found"
    message = "Despesa não encontrada."


class ParticipantNotFoundError(DomainError):
    status_code = 404
    code = "participant_not_found"
    message = "Participante não encontrado."


class PaymentNotFoundError(DomainError):
    status_code = 404
    code = "payment_not_found"
    message = "Pagamento não encontrado."


class ParticipantInUseError(DomainError):
    status_code = 409
    code = "participant_in_use"
    message = "Este participante está em despesas ou pagamentos e não pode ser excluído."


class PaymentExceedsBalanceError(DomainError):
    status_code = 409
    code = "payment_exceeds_balance"
    message = "O valor passa do que está em aberto entre essas pessoas."


class ExpenseChangedError(DomainError):
    status_code = 409
    code = "expense_changed"
    message = "A despesa foi alterada. Recarregue e tente de novo."


class ParticipantNameTakenError(DomainError):
    status_code = 409
    code = "participant_name_taken"
    message = "Já existe um participante com esse nome no grupo."


VALIDATION_MESSAGE = "Dados inválidos."
INTERNAL_MESSAGE = "Erro interno. Tente novamente."
INVALID_JSON = FieldError(
    field="body", code="invalid_json", message="O corpo não é um JSON válido."
)


MISSING_MESSAGES = {
    "name": "Informe o nome.",
    "description": "Informe a descrição.",
    "amount_cents": "Informe o valor.",
    "paid_by_id": "Informe quem pagou.",
    "version": "Informe a versão da despesa.",
    "email": "Informe o e-mail.",
    "password": "Informe a senha.",
    "from_participant_id": "Informe quem pagou.",
    "to_participant_id": "Informe quem recebeu.",
}
INVALID_PATH_MESSAGES = {
    "group_id": "O identificador do grupo precisa ser um UUID.",
    "expense_id": "O identificador da despesa precisa ser um UUID.",
    "user_id": "O identificador da conta precisa ser um UUID.",
    "participant_id": "O identificador do participante precisa ser um UUID.",
    "payment_id": "O identificador do pagamento precisa ser um UUID.",
}


def error_response(
    status_code: int,
    code: str,
    message: str,
    fields: Sequence[FieldError] = (),
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    body = ErrorResponse(error=ErrorDetail(code=code, message=message, fields=list(fields)))
    return JSONResponse(body.model_dump(), status_code=status_code, headers=headers)


def _field_error(error: Mapping[str, Any]) -> FieldError:
    """Traduz um erro do Pydantic ou do FastAPI para um erro de campo do contrato."""
    location = error["loc"]
    kind = error["type"]

    if kind == "json_invalid":
        return INVALID_JSON
    if location[0] == "path":
        field = str(location[-1])
        return FieldError(field=field, code="invalid_format", message=INVALID_PATH_MESSAGES[field])
    if len(location) == 1:  # o problema é o corpo inteiro
        if kind == "missing" or error.get("input") is None:  # ausente ou `null`
            return FieldError(field="body", code="required", message="Envie os dados em JSON.")
        if kind == "string_unicode":  # nome de campo com surrogate solto
            return FieldError(
                field="body",
                code="invalid_characters",
                message="O corpo tem caracteres não permitidos.",
            )
        return FieldError(
            field="body", code="invalid_type", message="O corpo precisa ser um objeto JSON."
        )

    field = str(location[1])
    if kind == "extra_forbidden":
        return FieldError(field=field, code="unknown_field", message="Campo não aceito.")
    if kind == "missing":
        # Um campo novo sem mensagem própria continua respondendo 400, e não 500.
        message = MISSING_MESSAGES.get(field, "Campo obrigatório.")
        return FieldError(field=field, code="required", message=message)
    # Os demais vêm dos validadores em `app/schemas/`, que já usam o código do contrato.
    return FieldError(field=field, code=kind, message=error["msg"])


async def _handle_domain_error(request: Request, error: DomainError) -> JSONResponse:
    return error_response(error.status_code, error.code, error.message, error.fields, error.headers)


async def _handle_validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
    fields: dict[str, FieldError] = {}
    for item in error.errors():
        field_error = _field_error(item)
        fields.setdefault(field_error.field, field_error)  # no máximo um erro por campo
    return error_response(400, "validation_error", VALIDATION_MESSAGE, list(fields.values()))


async def _handle_http_error(request: Request, error: HTTPException) -> JSONResponse:
    """Erros que o FastAPI e o Starlette geram sozinhos."""
    if error.status_code == 404:
        return error_response(404, "not_found", "Rota não encontrada.", headers=error.headers)
    if error.status_code == 405:
        return error_response(
            405, "method_not_allowed", "Método não aceito nesta rota.", headers=error.headers
        )
    if error.status_code == 400:  # corpo que o FastAPI não conseguiu ler (ex.: UTF-8 inválido)
        return error_response(400, "validation_error", VALIDATION_MESSAGE, [INVALID_JSON])
    return error_response(500, "internal_error", INTERNAL_MESSAGE)


class InternalErrorMiddleware:
    """Responde `500` no formato do contrato quando algo inesperado falha.

    É um middleware, e não um `exception_handler(Exception)`, para a resposta passar pelo CORS:
    sem isso, o navegador não deixa a tela ler o erro.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        started = False

        async def send_wrapper(message: Message) -> None:
            nonlocal started
            started = started or message["type"] == "http.response.start"
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        except Exception as error:
            # Sem a mensagem da exceção: a do banco pode repetir dados digitados.
            logger.error(
                "Erro inesperado (%s) em %s %s\n%s",
                type(error).__name__,
                scope["method"],
                scope["path"],
                "".join(traceback.format_tb(error.__traceback__)),
            )
            if started:
                raise
            response = error_response(500, "internal_error", INTERNAL_MESSAGE)
            await response(scope, receive, send)


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(DomainError, _handle_domain_error)
    app.add_exception_handler(RequestValidationError, _handle_validation_error)
    app.add_exception_handler(HTTPException, _handle_http_error)

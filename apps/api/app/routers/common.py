import uuid
from typing import Annotated, Any

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.db import get_engine, get_session
from app.errors import NotAuthenticatedError
from app.models import User
from app.schemas.errors import ErrorResponse
from app.services import accounts
from app.services.access import GroupAccess

SESSION_COOKIE = "rachai_session"

SessionDep = Annotated[Session, Depends(get_session)]


def current_user(request: Request) -> User:
    """A conta da sessão, ou `401`.

    Usa uma transação própria, encerrada aqui: as consultas da rota começam depois, e a
    leitura de um retrato único do banco continua podendo ser definida antes delas.
    """
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        with Session(get_engine()) as session:
            user = accounts.find_session_user(session, token)
        if user is not None:
            return user
    raise NotAuthenticatedError


CurrentUser = Annotated[User, Depends(current_user)]


def group_access(group_id: uuid.UUID, user: CurrentUser) -> GroupAccess:
    """Usada por toda rota abaixo de um grupo. O serviço faz a conferência (`find`)."""
    return GroupAccess(group_id=group_id, user_id=user.id)


GroupAccessDep = Annotated[GroupAccess, Depends(group_access)]


def error_docs(*status_codes: int) -> dict[int | str, dict[str, Any]]:
    """Respostas de erro mostradas em `/docs`."""
    return {status_code: {"model": ErrorResponse} for status_code in status_codes}

from fastapi import APIRouter, Request, Response

from app.config import session_cookie_secure
from app.routers.common import SESSION_COOKIE, CurrentUser, SessionDep, error_docs
from app.schemas.auth import LoginRequest, RegisterRequest, UserRead, is_valid_email
from app.services import accounts

router = APIRouter(prefix="/auth", tags=["auth"])


def _client_ip(request: Request) -> str:
    # O endereço da conexão. `X-Forwarded-For` não é confiável: quem pede escolhe o valor.
    return request.client.host if request.client else ""


def _set_session_cookie(response: Response, token: str, max_age: int) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        max_age=max_age,
        path="/",
        httponly=True,
        samesite="lax",
        secure=session_cookie_secure(),
    )


def _start_session(response: Response, token: str) -> None:
    _set_session_cookie(response, token, int(accounts.SESSION_LIFETIME.total_seconds()))


@router.post(
    "/register",
    status_code=201,
    response_model=UserRead,
    responses=error_docs(400, 403, 409, 413, 429),
)
def register(payload: RegisterRequest, request: Request, response: Response, session: SessionDep):
    user, token = accounts.register(
        session,
        email=payload.email,
        password=payload.password,
        ip=_client_ip(request),
        previous_token=request.cookies.get(SESSION_COOKIE),
    )
    _start_session(response, token)
    return user


@router.post("/login", response_model=UserRead, responses=error_docs(400, 401, 403, 413, 429))
def login(payload: LoginRequest, request: Request, response: Response, session: SessionDep):
    user, token = accounts.login(
        session,
        # O que não pode ser o e-mail de uma conta nem é procurado no banco.
        email=payload.email if is_valid_email(payload.email) else None,
        password=payload.password,
        ip=_client_ip(request),
        previous_token=request.cookies.get(SESSION_COOKIE),
    )
    _start_session(response, token)
    return user


@router.post("/logout", status_code=204, response_class=Response, responses=error_docs(403))
def logout(request: Request, session: SessionDep) -> Response:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        accounts.logout(session, token)
    response = Response(status_code=204)
    _set_session_cookie(response, "", max_age=0)  # o navegador apaga o cookie
    return response


@router.get("/me", response_model=UserRead, responses=error_docs(401))
def me(user: CurrentUser):
    return user

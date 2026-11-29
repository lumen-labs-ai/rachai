"""Contas e sessões (ADR 0008). Nada daqui registra e-mail, senha ou token em log."""

import hashlib
import secrets
import uuid
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.clock import utcnow
from app.errors import EmailTakenError, InvalidCredentialsError, violated_constraint
from app.models import UNIQUE_EMAIL_CONSTRAINT, User, UserSession
from app.services.passwords import hash_password, needs_rehash, verify_password
from app.services.rate_limit import (
    LOGIN_BY_EMAIL_AND_IP,
    LOGIN_BY_IP,
    REGISTER_BY_IP,
    limiter,
)

SESSION_LIFETIME = timedelta(days=7)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def find_user_by_email(session: Session, email: str) -> User | None:
    return session.scalar(select(User).where(User.email == email))


def find_session_user(session: Session, token: str) -> User | None:
    """A conta de uma sessão válida: existente e ainda não vencida."""
    return session.scalar(
        select(User)
        .join(UserSession, UserSession.user_id == User.id)
        .where(UserSession.token_hash == _token_hash(token), UserSession.expires_at > utcnow())
    )


def register(
    session: Session, *, email: str, password: str, ip: str, previous_token: str | None
) -> tuple[User, str]:
    """Cria a conta e já abre a sessão. Devolve a conta e o token do cookie."""
    limiter.count((("register", ip), REGISTER_BY_IP))
    user = User(email=email, password_hash=hash_password(password))
    session.add(user)
    try:
        session.flush()
    except IntegrityError as error:
        session.rollback()
        if violated_constraint(error) == UNIQUE_EMAIL_CONSTRAINT:
            raise EmailTakenError from None
        raise
    token = _open_session(session, user.id, previous_token)
    session.commit()
    return user, token


def login(
    session: Session, *, email: str | None, password: str, ip: str, previous_token: str | None
) -> tuple[User, str]:
    """`email` é `None` quando o texto enviado não pode ser o de uma conta."""
    by_email = ("login", email, ip)
    by_ip = ("login-ip", ip)
    # Conta antes de conferir a senha: acima do limite, ela nem é conferida.
    attempt = limiter.count((by_email, LOGIN_BY_EMAIL_AND_IP), (by_ip, LOGIN_BY_IP))
    try:
        user = None if email is None else find_user_by_email(session, email)
        if not verify_password(password, user.password_hash if user else None):
            raise InvalidCredentialsError
    except InvalidCredentialsError:
        raise  # a tentativa fica contada
    except Exception:
        # Uma falha da API não conta como tentativa de quem entrou.
        limiter.undo(attempt, by_email)
        limiter.undo(attempt, by_ip)
        raise
    limiter.undo(attempt, by_ip)
    limiter.reset(by_email)

    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(password)
    token = _open_session(session, user.id, previous_token)
    session.commit()
    return user, token


def logout(session: Session, token: str) -> None:
    session.execute(delete(UserSession).where(UserSession.token_hash == _token_hash(token)))
    session.commit()


def _open_session(session: Session, user_id: uuid.UUID, previous_token: str | None) -> str:
    """Cria uma sessão nova, encerra a que veio no pedido e apaga as vencidas da conta."""
    now = utcnow()
    if previous_token:
        session.execute(
            delete(UserSession).where(UserSession.token_hash == _token_hash(previous_token))
        )
    session.execute(
        delete(UserSession).where(UserSession.user_id == user_id, UserSession.expires_at <= now)
    )
    token = secrets.token_urlsafe(32)  # 256 bits
    session.add(
        UserSession(
            token_hash=_token_hash(token),
            user_id=user_id,
            created_at=now,
            expires_at=now + SESSION_LIFETIME,
        )
    )
    return token

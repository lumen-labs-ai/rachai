"""Conexão com o PostgreSQL e sessão por requisição."""

import os
from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session


def to_sqlalchemy_url(url: str) -> str:
    """Compose e CI usam `postgresql://`; o SQLAlchemy precisa saber que o driver é o psycopg 3."""
    if url.startswith("postgresql://"):
        return "postgresql+psycopg://" + url.removeprefix("postgresql://")
    return url


def database_url() -> str:
    url = os.getenv("DATABASE_URL")
    if not url:
        raise RuntimeError("Defina a variável de ambiente DATABASE_URL.")
    return to_sqlalchemy_url(url)


@lru_cache
def get_engine() -> Engine:
    # hide_parameters: nomes digitados pelas pessoas não vão para logs nem mensagens de erro.
    return create_engine(database_url(), pool_pre_ping=True, hide_parameters=True)


def use_single_snapshot(session: Session) -> None:
    """Faz as consultas seguintes verem o mesmo retrato do banco (`REPEATABLE READ`).

    Chame antes da primeira consulta da transação. A conexão volta ao padrão ao ser
    devolvida ao pool.
    """
    session.connection(execution_options={"isolation_level": "REPEATABLE READ"})


def get_session() -> Iterator[Session]:
    """Uma sessão por requisição. Quem faz o `commit` é o serviço."""
    with Session(get_engine(), expire_on_commit=False) as session:
        yield session

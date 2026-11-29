"""Banco de testes (ADR 0002): o nome do banco de `DATABASE_URL` mais `_test`.

O banco é criado se faltar e preparado com as migrações. O de desenvolvimento nunca é
apagado nem alterado: a conexão para criar o banco usa o banco `postgres` do servidor.
"""

import os
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import URL, Engine, create_engine, make_url, text

from app.db import get_engine, to_sqlalchemy_url
from app.services.rate_limit import limiter
from tests.helpers import new_client, register

API_DIR = Path(__file__).resolve().parent.parent
TEST_SUFFIX = "_test"


def _test_database_url() -> URL:
    base = os.getenv("DATABASE_URL")
    if not base:
        pytest.fail("Os testes com banco precisam da variável de ambiente DATABASE_URL.")
    url = make_url(to_sqlalchemy_url(base))
    return url.set(database=f"{url.database}{TEST_SUFFIX}")


def _create_database_if_missing(url: URL) -> None:
    server = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with server.connect() as connection:
        exists = connection.scalar(
            text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": url.database}
        )
        if not exists:
            quoted = server.dialect.identifier_preparer.quote(url.database)
            connection.execute(text(f"CREATE DATABASE {quoted}"))
    server.dispose()


@pytest.fixture(scope="session")
def alembic_config() -> Config:
    url = _test_database_url()
    config = Config(API_DIR / "alembic.ini")
    config.attributes["database_url"] = url.render_as_string(hide_password=False)
    return config


@pytest.fixture(scope="session")
def database(alembic_config: Config) -> Iterator[Engine]:
    """Prepara o banco de testes do zero e aponta a API para ele."""
    url = make_url(alembic_config.attributes["database_url"])
    assert url.database.endswith(TEST_SUFFIX)  # trava antes de apagar qualquer coisa
    _create_database_if_missing(url)

    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE"))
        connection.execute(text("CREATE SCHEMA public"))
    command.upgrade(alembic_config, "head")

    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("DATABASE_URL", alembic_config.attributes["database_url"])
        get_engine.cache_clear()
        yield engine
        get_engine().dispose()
        get_engine.cache_clear()
    engine.dispose()


@pytest.fixture
def clean_database(database: Engine) -> Engine:
    with database.begin() as connection:
        connection.execute(
            text(
                "TRUNCATE payments, expense_shares, expenses, participants, group_members, groups, "
                "sessions, users"
            )
        )
    return database


@pytest.fixture(autouse=True)
def default_cookie_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    """Vale o padrão da API (`Secure`), mesmo no Compose local, que define `false`."""
    monkeypatch.delenv("SESSION_COOKIE_SECURE", raising=False)


@pytest.fixture(autouse=True)
def fresh_limiter() -> Iterator[None]:
    """A contagem de tentativas fica na memória: cada teste começa do zero."""
    limiter.clear()
    yield
    limiter.clear()


@pytest.fixture
def client(clean_database: Engine) -> Iterator[TestClient]:
    """Um navegador com a sessão de uma conta recém-criada."""
    with new_client() as test_client:
        register(test_client)
        yield test_client


@pytest.fixture
def anonymous(clean_database: Engine) -> Iterator[TestClient]:
    """Um navegador sem sessão."""
    with new_client() as test_client:
        yield test_client


@pytest.fixture
def sign_up(clean_database: Engine) -> Callable[[str], TestClient]:
    """Cria outra conta e devolve um navegador com a sessão dela."""

    def create(email: str) -> TestClient:
        other = new_client()
        register(other, email)
        return other

    return create


@pytest.fixture
def group_id(client: TestClient) -> str:
    response = client.post("/groups", json={"name": "Viagem de férias"})
    assert response.status_code == 201
    return response.json()["id"]

"""Migrações, persistência e leitura de `DATABASE_URL`."""

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, inspect, text

from app.db import database_url, get_engine, to_sqlalchemy_url
from app.main import app


def test_uses_psycopg_driver() -> None:
    url = to_sqlalchemy_url("postgresql://u:p@db:5432/rachai")

    assert url == "postgresql+psycopg://u:p@db:5432/rachai"
    assert to_sqlalchemy_url(url) == url


def test_requires_database_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)

    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        database_url()


def test_tests_use_a_separate_database(database: Engine) -> None:
    assert database.url.database.endswith("_test")
    assert get_engine().url.database == database.url.database


def test_models_match_the_migrations(alembic_config: Config, database: Engine) -> None:
    command.check(alembic_config)  # falha se um modelo mudou sem migração


def test_migration_creates_the_documented_schema(database: Engine) -> None:
    inspector = inspect(database)
    assert {"groups", "participants"} <= set(inspector.get_table_names())

    with database.connect() as connection:
        index = connection.scalar(
            text(
                "SELECT indexdef FROM pg_indexes "
                "WHERE indexname = 'uq_participants_group_id_lower_name'"
            )
        )
    assert index.startswith("CREATE UNIQUE INDEX")
    assert "(group_id, lower((name)::text))" in index

    checks = {
        check["name"]
        for table in ("groups", "participants")
        for check in inspector.get_check_constraints(table)
    }
    assert checks == {"ck_groups_name_not_empty", "ck_participants_name_not_empty"}
    foreign_key = inspector.get_foreign_keys("participants")[0]
    assert foreign_key["referred_table"] == "groups"
    assert not foreign_key["options"].get("ondelete")


def test_migration_can_be_reverted_and_reapplied(alembic_config: Config, database: Engine) -> None:
    command.downgrade(alembic_config, "base")
    try:
        assert not {"groups", "participants"} & set(inspect(database).get_table_names())
    finally:
        command.upgrade(alembic_config, "head")
    assert {"groups", "participants"} <= set(inspect(database).get_table_names())


def test_data_survives_an_api_restart(client: TestClient, alembic_config: Config) -> None:
    group = client.post("/groups", json={"name": "Fica salvo"}).json()
    participant = client.post(f"/groups/{group['id']}/participants", json={"name": "Ana"}).json()

    # Como em um reinício: conexões fechadas, migração rodada de novo e aplicação nova.
    get_engine().dispose()
    get_engine.cache_clear()
    command.upgrade(alembic_config, "head")

    with TestClient(app) as restarted:
        assert restarted.get("/groups").json() == {"items": [group]}
        participants = restarted.get(f"/groups/{group['id']}/participants").json()
    assert participants == {"items": [participant]}

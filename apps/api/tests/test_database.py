"""Migrações, persistência e leitura de `DATABASE_URL`."""

import uuid

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, inspect, text
from sqlalchemy.exc import IntegrityError

from app.db import database_url, get_engine, to_sqlalchemy_url
from tests.helpers import add_participants, new_client, register, take_ownership

TABLES = {
    "groups",
    "participants",
    "expenses",
    "expense_shares",
    "users",
    "sessions",
    "group_members",
    "payments",
}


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


def test_migration_creates_the_expense_tables(database: Engine) -> None:
    inspector = inspect(database)
    columns = {
        table: {
            column["name"]: (str(column["type"]), column["nullable"])
            for column in inspector.get_columns(table)
        }
        for table in ("expenses", "expense_shares")
    }
    assert columns == {
        "expenses": {
            "id": ("UUID", False),
            "group_id": ("UUID", False),
            "paid_by_id": ("UUID", False),
            "description": ("VARCHAR(100)", False),
            "amount_cents": ("BIGINT", False),
            "created_at": ("TIMESTAMP", False),
            "version": ("INTEGER", False),
        },
        "expense_shares": {
            "expense_id": ("UUID", False),
            "participant_id": ("UUID", False),
            "share_cents": ("BIGINT", False),
        },
    }
    assert inspector.get_pk_constraint("expense_shares")["constrained_columns"] == [
        "expense_id",
        "participant_id",
    ]
    foreign_keys = {
        (table, key["constrained_columns"][0], key["referred_table"])
        for table in columns
        for key in inspector.get_foreign_keys(table)
        if not key["options"].get("ondelete")
    }
    assert foreign_keys == {
        ("expenses", "group_id", "groups"),
        ("expenses", "paid_by_id", "participants"),
        ("expense_shares", "expense_id", "expenses"),
        ("expense_shares", "participant_id", "participants"),
    }
    indexes = {i["name"]: i["column_names"] for i in inspector.get_indexes("expenses")}
    assert indexes == {"ix_expenses_group_id_created_at": ["group_id", "created_at"]}
    checks = {
        check["name"] for table in columns for check in inspector.get_check_constraints(table)
    }
    assert checks == {
        "ck_expenses_description_not_empty",
        "ck_expenses_amount_cents_range",
        "ck_expense_shares_share_cents_not_negative",
        "ck_expenses_version_positive",
    }


@pytest.mark.parametrize(
    ("description", "amount", "share", "constraint"),
    [
        ("", 1, 1, "ck_expenses_description_not_empty"),
        ("x", 0, 0, "ck_expenses_amount_cents_range"),
        ("x", 100_000_001, 1, "ck_expenses_amount_cents_range"),
        ("x", 1, -1, "ck_expense_shares_share_cents_not_negative"),
    ],
)
def test_database_refuses_invalid_expense(
    client: TestClient,
    clean_database: Engine,
    group_id: str,
    description: str,
    amount: int,
    share: int,
    constraint: str,
) -> None:
    person = client.post(f"/groups/{group_id}/participants", json={"name": "Ana"}).json()["id"]
    values = {"group": group_id, "person": person, "description": description}
    values |= {"id": uuid.uuid4(), "amount": amount, "share": share}

    with pytest.raises(IntegrityError, match=constraint):
        with clean_database.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO expenses (id, group_id, paid_by_id, description, amount_cents) "
                    "VALUES (:id, :group, :person, :description, :amount)"
                ),
                values,
            )
            connection.execute(
                text("INSERT INTO expense_shares VALUES (:id, :person, :share)"), values
            )


def test_new_migration_keeps_existing_data(client: TestClient, alembic_config: Config) -> None:
    group = client.post("/groups", json={"name": "Antes"}).json()
    participant = client.post(f"/groups/{group['id']}/participants", json={"name": "Ana"}).json()

    # Volta ao esquema anterior, com dados, e aplica a migração das despesas por cima.
    get_engine().dispose()
    command.downgrade(alembic_config, "0001")
    try:
        assert "expenses" not in inspect(get_engine()).get_table_names()
    finally:
        command.upgrade(alembic_config, "head")
    # A volta apagou as contas: os dados antigos voltam a aparecer para quem os assumir.
    register(client)
    assert take_ownership(get_engine()) == 1

    assert client.get("/groups").json() == {"items": [group]}
    participants = client.get(f"/groups/{group['id']}/participants").json()
    assert participants == {"items": [participant]}
    assert client.get(f"/groups/{group['id']}/expenses").json() == {"items": []}


def test_database_refuses_version_below_1(client: TestClient, clean_database: Engine) -> None:
    group = client.post("/groups", json={"name": "Grupo"}).json()["id"]
    person = client.post(f"/groups/{group}/participants", json={"name": "Ana"}).json()["id"]

    with pytest.raises(IntegrityError, match="ck_expenses_version_positive"):
        with clean_database.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO expenses "
                    "(id, group_id, paid_by_id, description, amount_cents, version) "
                    "VALUES (:id, :group, :person, 'x', 1, 0)"
                ),
                {"id": uuid.uuid4(), "group": group, "person": person},
            )


def test_version_migration_gives_existing_expenses_version_1(
    client: TestClient, alembic_config: Config
) -> None:
    group = client.post("/groups", json={"name": "Antes"}).json()["id"]
    person = client.post(f"/groups/{group}/participants", json={"name": "Ana"}).json()["id"]
    expense_id = str(uuid.uuid4())

    # Volta ao esquema sem `version` e grava uma despesa como a versão anterior gravava.
    get_engine().dispose()
    command.downgrade(alembic_config, "0002")
    try:
        columns = {c["name"] for c in inspect(get_engine()).get_columns("expenses")}
        assert "version" not in columns
        with get_engine().begin() as connection:
            values = {"id": expense_id, "group": group, "person": person}
            connection.execute(
                text(
                    "INSERT INTO expenses (id, group_id, paid_by_id, description, amount_cents) "
                    "VALUES (:id, :group, :person, 'Antiga', 700)"
                ),
                values,
            )
            connection.execute(
                text("INSERT INTO expense_shares VALUES (:id, :person, 700)"), values
            )
    finally:
        get_engine().dispose()
        command.upgrade(alembic_config, "head")
    register(client)
    take_ownership(get_engine())

    (expense,) = client.get(f"/groups/{group}/expenses").json()["items"]
    assert (expense["id"], expense["amount_cents"], expense["version"]) == (expense_id, 700, 1)
    assert expense["shares"] == [{"participant_id": person, "share_cents": 700}]
    edited = client.put(
        f"/groups/{group}/expenses/{expense_id}",
        json={"description": "Editada", "amount_cents": 800, "paid_by_id": person, "version": 1},
    )
    assert (edited.status_code, edited.json()["version"]) == (200, 2)


def test_migration_creates_the_account_tables(database: Engine) -> None:
    inspector = inspect(database)
    tables = ("users", "sessions", "group_members")
    columns = {
        table: {
            column["name"]: (str(column["type"]), column["nullable"])
            for column in inspector.get_columns(table)
        }
        for table in tables
    }
    assert columns == {
        "users": {
            "id": ("UUID", False),
            "email": ("VARCHAR(254)", False),
            "password_hash": ("TEXT", False),
            "created_at": ("TIMESTAMP", False),
        },
        "sessions": {
            "token_hash": ("CHAR(64)", False),
            "user_id": ("UUID", False),
            "created_at": ("TIMESTAMP", False),
            "expires_at": ("TIMESTAMP", False),
        },
        "group_members": {
            "group_id": ("UUID", False),
            "user_id": ("UUID", False),
            "role": ("VARCHAR(6)", False),
            "created_at": ("TIMESTAMP", False),
        },
    }
    assert [u["name"] for u in inspector.get_unique_constraints("users")] == ["uq_users_email"]
    assert inspector.get_pk_constraint("group_members")["name"] == "pk_group_members"
    foreign_keys = {
        (table, key["constrained_columns"][0], key["referred_table"])
        for table in tables
        for key in inspector.get_foreign_keys(table)
        if not key["options"].get("ondelete")
    }
    assert foreign_keys == {
        ("sessions", "user_id", "users"),
        ("group_members", "group_id", "groups"),
        ("group_members", "user_id", "users"),
    }
    with database.connect() as connection:
        definitions = dict(
            connection.execute(
                text("SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'")
            ).all()
        )
    owner_index = definitions["uq_group_members_owner"]
    assert owner_index.startswith("CREATE UNIQUE INDEX")
    assert "(group_id) WHERE ((role)::text = 'owner'::text)" in owner_index
    assert "ix_group_members_user_id" in definitions
    assert "ix_sessions_user_id" in definitions


def test_accounts_migration_changes_no_existing_data(
    client: TestClient, alembic_config: Config
) -> None:
    group = client.post("/groups", json={"name": "Antigo"}).json()
    participant = client.post(f"/groups/{group['id']}/participants", json={"name": "Bia"}).json()
    body = {"description": "Mercado", "amount_cents": 700, "paid_by_id": participant["id"]}
    expense = client.post(f"/groups/{group['id']}/expenses", json=body).json()

    def rows() -> list:
        # `xmin` muda se a linha for regravada.
        # As colunas de `groups` são citadas: a migração seguinte acrescenta uma.
        columns = {"groups": "id, name, created_at"}
        with get_engine().connect() as connection:
            return [
                connection.execute(
                    text(f"SELECT xmin::text, {columns.get(table, '*')} FROM {table} ORDER BY 2")
                ).all()
                for table in ("groups", "participants", "expenses", "expense_shares")
            ]

    get_engine().dispose()
    command.downgrade(alembic_config, "0003")
    try:
        assert "users" not in inspect(get_engine()).get_table_names()
        before = rows()
        get_engine().dispose()
    finally:
        command.upgrade(alembic_config, "head")

    assert rows() == before
    with get_engine().connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM group_members")) == 0
    # Sem o comando, o grupo antigo não aparece para ninguém.
    register(client)
    assert client.get("/groups").json() == {"items": []}
    assert client.get(f"/groups/{group['id']}/expenses").status_code == 404
    assert take_ownership(get_engine()) == 1
    assert client.get("/groups").json() == {"items": [group]}
    assert client.get(f"/groups/{group['id']}/expenses").json() == {"items": [expense]}


@pytest.mark.parametrize(
    ("role", "constraint"),
    [("owner", "uq_group_members_owner"), ("admin", "ck_group_members_role")],
)
def test_database_refuses_second_owner_and_unknown_role(
    client: TestClient, sign_up, clean_database: Engine, role: str, constraint: str
) -> None:
    group = client.post("/groups", json={"name": "Grupo"}).json()["id"]
    other = sign_up("bia@exemplo.com").get("/auth/me").json()["id"]

    with pytest.raises(IntegrityError, match=constraint):
        with clean_database.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO group_members (group_id, user_id, role) "
                    "VALUES (:group, :user, :role)"
                ),
                {"group": group, "user": other, "role": role},
            )


def test_migration_creates_the_payments_table(database: Engine) -> None:
    inspector = inspect(database)
    columns = {
        column["name"]: (str(column["type"]), column["nullable"])
        for column in inspector.get_columns("payments")
    }
    assert columns == {
        "id": ("UUID", False),
        "group_id": ("UUID", False),
        "from_participant_id": ("UUID", False),
        "to_participant_id": ("UUID", False),
        "amount_cents": ("BIGINT", False),
        "created_at": ("TIMESTAMP", False),
        "canceled_at": ("TIMESTAMP", True),
    }
    deleted_at = {c["name"]: c for c in inspector.get_columns("groups")}["deleted_at"]
    assert (str(deleted_at["type"]), deleted_at["nullable"]) == ("TIMESTAMP", True)
    foreign_keys = {
        (key["constrained_columns"][0], key["referred_table"])
        for key in inspector.get_foreign_keys("payments")
        if not key["options"].get("ondelete")
    }
    assert foreign_keys == {
        ("group_id", "groups"),
        ("from_participant_id", "participants"),
        ("to_participant_id", "participants"),
    }
    indexes = {i["name"]: i["column_names"] for i in inspector.get_indexes("payments")}
    assert indexes == {"ix_payments_group_id_created_at": ["group_id", "created_at"]}
    assert {check["name"] for check in inspector.get_check_constraints("payments")} == {
        "ck_payments_amount_cents_range",
        "ck_payments_different_participants",
    }


@pytest.mark.parametrize(
    ("amount", "same", "constraint"),
    [
        (0, False, "ck_payments_amount_cents_range"),
        (100_000_001, False, "ck_payments_amount_cents_range"),
        (1, True, "ck_payments_different_participants"),
    ],
)
def test_database_refuses_invalid_payment(
    client: TestClient, clean_database: Engine, amount: int, same: bool, constraint: str
) -> None:
    group = client.post("/groups", json={"name": "Grupo"}).json()["id"]
    ana, bia = add_participants(client, group, "Ana", "Bia")
    values = {"id": uuid.uuid4(), "group": group, "ana": ana, "amount": amount}
    values["bia"] = ana if same else bia

    with pytest.raises(IntegrityError, match=constraint):
        with clean_database.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO payments (id, group_id, from_participant_id, "
                    "to_participant_id, amount_cents) VALUES (:id, :group, :ana, :bia, :amount)"
                ),
                values,
            )


def test_payments_migration_keeps_accounts_and_groups(
    client: TestClient, alembic_config: Config
) -> None:
    group = client.post("/groups", json={"name": "Antes"}).json()
    (person,) = add_participants(client, group["id"], "Ana")
    body = {"description": "Mercado", "amount_cents": 700, "paid_by_id": person}
    expense = client.post(f"/groups/{group['id']}/expenses", json=body).json()

    # Volta ao esquema só com contas, com dados, e aplica a migração dos pagamentos.
    get_engine().dispose()
    command.downgrade(alembic_config, "0004")
    try:
        assert "payments" not in inspect(get_engine()).get_table_names()
    finally:
        get_engine().dispose()
        command.upgrade(alembic_config, "head")

    # A sessão, a conta, o dono e o grupo continuam: nada precisa ser refeito.
    assert client.get("/groups").json() == {"items": [group]}
    base = f"/groups/{group['id']}"
    assert client.get(base + "/expenses").json() == {"items": [expense]}
    assert client.get(base + "/payments").json() == {"items": []}


def test_migration_can_be_reverted_and_reapplied(alembic_config: Config, database: Engine) -> None:
    command.downgrade(alembic_config, "base")
    try:
        assert not TABLES & set(inspect(database).get_table_names())
    finally:
        command.upgrade(alembic_config, "head")
    assert TABLES <= set(inspect(database).get_table_names())


def test_data_survives_an_api_restart(client: TestClient, alembic_config: Config) -> None:
    group = client.post("/groups", json={"name": "Fica salvo"}).json()
    participant = client.post(f"/groups/{group['id']}/participants", json={"name": "Ana"}).json()

    expense = client.post(
        f"/groups/{group['id']}/expenses",
        json={"description": "Mercado", "amount_cents": 1000, "paid_by_id": participant["id"]},
    ).json()

    # Como em um reinício: conexões fechadas, migração rodada de novo e aplicação nova.
    get_engine().dispose()
    get_engine.cache_clear()
    command.upgrade(alembic_config, "head")

    with new_client(cookies=client.cookies) as restarted:  # a sessão continua valendo
        assert restarted.get("/groups").json() == {"items": [group]}
        participants = restarted.get(f"/groups/{group['id']}/participants").json()
        expenses = restarted.get(f"/groups/{group['id']}/expenses").json()
    assert participants == {"items": [participant]}
    assert expenses == {"items": [expense]}

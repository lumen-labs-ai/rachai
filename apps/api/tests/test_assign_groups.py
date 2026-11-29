"""O comando que entrega os grupos antigos a uma conta. Só dados fictícios, no banco de testes."""

import os
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from app.assign_groups import main
from tests.helpers import EMAIL

API_DIR = Path(__file__).resolve().parent.parent
OLD = [uuid.UUID(int=number) for number in (1, 2, 3)]


@pytest.fixture
def old_groups(client: TestClient, clean_database: Engine) -> list[str]:
    """Três grupos como os de antes do login: sem membros, com participante e despesa."""
    with clean_database.begin() as connection:
        for group in OLD:
            values = {"group": group, "person": uuid.uuid4(), "expense": uuid.uuid4()}
            for statement in (
                "INSERT INTO groups (id, name) VALUES (:group, 'Antigo')",
                "INSERT INTO participants (id, group_id, name) VALUES (:person, :group, 'Ana')",
                "INSERT INTO expenses (id, group_id, paid_by_id, description, amount_cents) "
                "VALUES (:expense, :group, :person, 'Mercado', 100)",
                "INSERT INTO expense_shares VALUES (:expense, :person, 100)",
            ):
                connection.execute(text(statement), values)
    return [str(group) for group in OLD]


def data(engine: Engine) -> list:
    """Tudo o que o comando não pode mudar."""
    with engine.connect() as connection:
        return [
            connection.execute(text(f"SELECT xmin::text, * FROM {table} ORDER BY 2, 3")).all()
            for table in ("groups", "participants", "expenses", "expense_shares", "users")
        ]


def owners(engine: Engine) -> dict[str, str]:
    with engine.connect() as connection:
        rows = connection.execute(
            text(
                "SELECT group_id::text, email FROM group_members "
                "JOIN users ON users.id = user_id WHERE role = 'owner'"
            )
        )
        return dict(rows.all())


def visible(client: TestClient) -> set[str]:
    return {group["id"] for group in client.get("/groups").json()["items"]}


def test_old_groups_are_invisible_until_assigned(
    client: TestClient, sign_up, old_groups: list[str]
) -> None:
    other = sign_up("bia@exemplo.com")

    for browser in (client, other):
        assert visible(browser) == set()
        assert browser.get(f"/groups/{old_groups[0]}/expenses").status_code == 404


def test_assigns_every_ownerless_group(
    client: TestClient,
    clean_database: Engine,
    old_groups: list[str],
    capsys: pytest.CaptureFixture,
) -> None:
    before = data(clean_database)

    assert main(["--email", "  ANA@exemplo.com "]) == 0

    output = capsys.readouterr()
    assert output.out == "Grupos atribuídos: 3.\n"
    assert output.err == ""
    assert owners(clean_database) == dict.fromkeys(old_groups, EMAIL)
    assert visible(client) == set(old_groups)
    expenses = client.get(f"/groups/{old_groups[0]}/expenses").json()["items"]
    assert [expense["amount_cents"] for expense in expenses] == [100]
    assert data(clean_database) == before  # nada apagado nem regravado


def test_repeating_changes_nothing(
    clean_database: Engine, old_groups: list[str], capsys: pytest.CaptureFixture
) -> None:
    main(["--email", EMAIL])
    capsys.readouterr()

    assert main(["--email", EMAIL]) == 0

    assert capsys.readouterr().out == "Grupos atribuídos: 0.\n"


def test_never_takes_a_group_that_has_an_owner(
    client: TestClient,
    sign_up,
    clean_database: Engine,
    old_groups: list[str],
    capsys: pytest.CaptureFixture,
) -> None:
    bia = sign_up("bia@exemplo.com")
    theirs = bia.post("/groups", json={"name": "Da Bia"}).json()["id"]

    main(["--email", EMAIL])
    assert main(["--email", EMAIL, "--group-id", theirs]) == 0

    assert capsys.readouterr().out == "Grupos atribuídos: 3.\nGrupos atribuídos: 0.\n"
    assert owners(clean_database)[theirs] == "bia@exemplo.com"
    assert theirs not in visible(client)


def test_assigns_a_single_group(
    client: TestClient,
    clean_database: Engine,
    old_groups: list[str],
    capsys: pytest.CaptureFixture,
) -> None:
    assert main(["--email", EMAIL, "--group-id", old_groups[1].upper()]) == 0

    assert capsys.readouterr().out == "Grupos atribuídos: 1.\n"
    assert owners(clean_database) == {old_groups[1]: EMAIL}
    assert visible(client) == {old_groups[1]}


def test_an_account_already_in_the_group_becomes_its_owner(
    client: TestClient, clean_database: Engine, old_groups: list[str]
) -> None:
    with clean_database.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO group_members (group_id, user_id, role) "
                "SELECT :group, id, 'member' FROM users"
            ),
            {"group": old_groups[0]},
        )

    assert main(["--email", EMAIL, "--group-id", old_groups[0]]) == 0

    assert owners(clean_database) == {old_groups[0]: EMAIL}


@pytest.mark.parametrize(
    ("arguments", "message"),
    [
        (["--email", "ninguem@exemplo.com"], "Não há conta com o e-mail informado."),
        (["--email", "nem-e-email"], "Não há conta com o e-mail informado."),
        (
            ["--email", EMAIL, "--group-id", str(uuid.UUID(int=99))],
            "Não há grupo com o identificador informado.",
        ),
    ],
)
def test_fails_without_changing_anything(
    clean_database: Engine,
    old_groups: list[str],
    capsys: pytest.CaptureFixture,
    arguments: list[str],
    message: str,
) -> None:
    assert main(arguments) == 1

    output = capsys.readouterr()
    assert output.out == ""
    assert output.err == f"Erro: {message} Nada foi alterado.\n"
    assert arguments[1] not in output.err  # o e-mail não vai para a saída
    assert owners(clean_database) == {}


@pytest.mark.parametrize(
    "arguments", [[], ["--group-id", str(OLD[0])], ["--email", EMAIL, "--group-id", "abc"]]
)
def test_refuses_invalid_arguments(
    clean_database: Engine, old_groups: list[str], arguments: list[str]
) -> None:
    with pytest.raises(SystemExit) as stop:
        main(arguments)

    assert stop.value.code == 2
    assert owners(clean_database) == {}


def test_runs_as_a_module(clean_database: Engine, old_groups: list[str], alembic_config) -> None:
    environment = {
        **os.environ,
        "DATABASE_URL": alembic_config.attributes["database_url"],
        "PYTHONIOENCODING": "utf-8",
    }

    result = subprocess.run(
        [sys.executable, "-m", "app.assign_groups", "--email", EMAIL],
        cwd=API_DIR,
        env=environment,
        capture_output=True,
        encoding="utf-8",
        timeout=60,
    )

    assert (result.returncode, result.stdout) == (0, "Grupos atribuídos: 3.\n"), result.stderr
    assert owners(clean_database) == dict.fromkeys(old_groups, EMAIL)

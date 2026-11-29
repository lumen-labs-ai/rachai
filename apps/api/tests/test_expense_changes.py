"""Editar e excluir despesas (docs/api.md, "Editar e excluir despesas"; ADR 0006)."""

import time
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from app.services import expenses as expenses_service
from tests.helpers import add_participants, assert_error, assert_field_errors

UNKNOWN_ID = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"
CHANGED_MESSAGE = "A despesa foi alterada. Recarregue e tente de novo."


@pytest.fixture
def people(client: TestClient, group_id: str) -> list[str]:
    """Três participantes, na ordem de inclusão: A, B e C."""
    return add_participants(client, group_id, "Ana", "Bia", "Caio")


@pytest.fixture
def expense(client: TestClient, group_id: str, people: list[str]) -> dict:
    """R$ 10,00 pagos por A e divididos por A, B e C."""
    return create(client, group_id, people[0])


def create(client: TestClient, group_id: str, payer: str, **changes: object) -> dict:
    payload = {"description": "Mercado", "amount_cents": 1000, "paid_by_id": payer, **changes}
    response = client.post(f"/groups/{group_id}/expenses", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def edit_body(expense: dict, **changes: object) -> dict:
    """O corpo que a tela mandaria sem mudar nada, com as mudanças por cima."""
    fields = ("description", "amount_cents", "paid_by_id", "version")
    return {field: expense[field] for field in fields} | changes


def url(expense: dict) -> str:
    return f"/groups/{expense['group_id']}/expenses/{expense['id']}"


def put(client: TestClient, expense: dict, **changes: object):
    return client.put(url(expense), json=edit_body(expense, **changes))


def delete(client: TestClient, expense: dict, version: object = None):
    chosen = expense["version"] if version is None else version
    return client.delete(url(expense), params={"version": chosen})


def listed(client: TestClient, group_id: str) -> list[dict]:
    response = client.get(f"/groups/{group_id}/expenses")
    assert response.status_code == 200
    return response.json()["items"]


def parts(expense: dict) -> list[tuple[str, int]]:
    return [(share["participant_id"], share["share_cents"]) for share in expense["shares"]]


def count_rows(engine: Engine) -> tuple[int, int]:
    with engine.connect() as connection:
        return (
            connection.scalar(text("SELECT count(*) FROM expenses")),
            connection.scalar(text("SELECT count(*) FROM expense_shares")),
        )


# Versão


def test_new_expense_starts_at_version_1(client: TestClient, group_id: str, expense: dict) -> None:
    assert expense["version"] == 1
    assert listed(client, group_id)[0]["version"] == 1


def test_every_accepted_edit_adds_1_even_if_nothing_changes(
    client: TestClient, group_id: str, expense: dict
) -> None:
    second = put(client, expense)
    third = put(client, second.json())

    assert (second.status_code, third.status_code) == (200, 200)
    assert second.json() == {**expense, "version": 2}
    assert third.json() == {**expense, "version": 3}
    assert listed(client, group_id) == [third.json()]


# Edição


def test_edits_every_field(
    client: TestClient, group_id: str, people: list[str], expense: dict
) -> None:
    a, b, c = people

    response = put(
        client,
        expense,
        description="  Mercado   do mês ",
        amount_cents=1201,
        paid_by_id=b,
        split_between_ids=[c, a],
    )

    assert response.status_code == 200
    assert response.json() == {
        "id": expense["id"],
        "group_id": group_id,
        "description": "Mercado do mês",
        "amount_cents": 1201,
        "paid_by_id": b,
        "shares": [
            {"participant_id": a, "share_cents": 601},
            {"participant_id": c, "share_cents": 600},
        ],
        "created_at": expense["created_at"],
        "version": 2,
    }
    assert listed(client, group_id) == [response.json()]


def test_keeps_the_place_in_the_list(client: TestClient, group_id: str, people: list[str]) -> None:
    older = create(client, group_id, people[0], description="Antiga")
    newer = create(client, group_id, people[0], description="Nova")

    edited = put(client, older, description="Antiga editada").json()

    assert listed(client, group_id) == [newer, edited]


@pytest.mark.parametrize(
    ("amount", "sent", "expected"),
    [
        # A tabela do contrato: A=0, B=1, C=2 e D=3, que entrou depois da despesa.
        (1000, None, {0: 334, 1: 333, 2: 333}),
        (900, None, {0: 300, 1: 300, 2: 300}),
        (1000, [0, 1, 2, 3], {0: 250, 1: 250, 2: 250, 3: 250}),
        (1000, [3], {3: 1000}),
        # Sobras na ordem do grupo.
        (1, None, {0: 1, 1: 0, 2: 0}),
        (1001, [3, 2, 1], {1: 334, 2: 334, 3: 333}),
    ],
)
def test_recalculates_the_shares(
    client: TestClient,
    group_id: str,
    people: list[str],
    expense: dict,
    amount: int,
    sent: list[int] | None,
    expected: dict[int, int],
) -> None:
    ids = people + add_participants(client, group_id, "Duda")
    changes: dict[str, object] = {"amount_cents": amount}
    if sent is not None:
        changes["split_between_ids"] = [ids[i] for i in sent]

    response = put(client, expense, **changes)

    assert response.status_code == 200
    assert parts(response.json()) == [(ids[i], share) for i, share in expected.items()]
    assert listed(client, group_id) == [response.json()]


def test_without_split_keeps_the_same_people(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    a, b, c = people
    only_two = create(client, group_id, a, split_between_ids=[b, c])
    (newcomer,) = add_participants(client, group_id, "Duda")

    response = put(client, only_two, amount_cents=500, paid_by_id=newcomer)

    assert response.status_code == 200
    assert response.json()["paid_by_id"] == newcomer  # citado, pode passar a pagar
    assert parts(response.json()) == [(b, 250), (c, 250)]


def test_without_split_keeps_more_than_500_people(
    client: TestClient, clean_database: Engine, group_id: str
) -> None:
    ids = [str(uuid.UUID(int=number)) for number in range(1, 502)]
    with clean_database.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO participants (id, group_id, name, created_at) "
                "VALUES (:id, :group_id, :name, '2026-01-01T00:00:00Z')"
            ),
            [{"id": i, "group_id": group_id, "name": i} for i in ids],
        )
    everyone = create(client, group_id, ids[0])

    kept = put(client, everyone, amount_cents=501)
    above = put(client, kept.json(), split_between_ids=ids)

    assert kept.status_code == 200
    assert parts(kept.json()) == [(i, 1) for i in ids]
    assert_field_errors(above, {"split_between_ids": "too_long"})
    assert listed(client, group_id) == [kept.json()]


def test_shares_always_add_up_after_many_edits(client: TestClient, group_id: str) -> None:
    ids = add_participants(client, group_id, *"ABCDEFGHIJ")
    current = create(client, group_id, ids[0])

    for step in range(1, 11):
        amount = [1, 7, 999, 100_000_000, 1001][step % 5]
        response = put(client, current, amount_cents=amount, split_between_ids=ids[:step][::-1])

        assert response.status_code == 200
        current = response.json()
        assert current["version"] == step + 1
        assert [person for person, _ in parts(current)] == ids[:step]
        assert sum(share for _, share in parts(current)) == amount
    assert listed(client, group_id) == [current]


def test_accepts_uppercase_ids(client: TestClient, people: list[str], expense: dict) -> None:
    address = f"/groups/{expense['group_id'].upper()}/expenses/{expense['id'].upper()}"

    edited = client.put(address, json=edit_body(expense, paid_by_id=people[1].upper()))
    deleted = client.delete(address, params={"version": 2})

    assert edited.status_code == 200
    assert edited.json()["id"] == expense["id"]
    assert edited.json()["paid_by_id"] == people[1]
    assert deleted.status_code == 204


# As mesmas validações do POST


@pytest.mark.parametrize(
    ("field", "value", "code"),
    [
        ("description", "", "required"),
        ("description", "   ", "required"),
        ("description", None, "required"),
        ("description", 10, "invalid_type"),
        ("description", "a" * 101, "too_long"),
        ("description", "Mercado\u200b", "invalid_characters"),
        ("description", "\u0301", "invalid_characters"),
        ("amount_cents", 0, "out_of_range"),
        ("amount_cents", -100, "out_of_range"),
        ("amount_cents", 100_000_001, "out_of_range"),
        ("amount_cents", 12.5, "invalid_type"),
        ("amount_cents", 1250.0, "invalid_type"),
        ("amount_cents", "1250", "invalid_type"),
        ("amount_cents", True, "invalid_type"),
        ("amount_cents", None, "required"),
        ("paid_by_id", None, "required"),
        ("paid_by_id", "  ", "required"),
        ("paid_by_id", 1, "invalid_type"),
        ("paid_by_id", "ana", "invalid_format"),
        ("paid_by_id", UNKNOWN_ID, "not_in_group"),
        ("split_between_ids", None, "required"),
        ("split_between_ids", [], "required"),
        ("split_between_ids", "todos", "invalid_type"),
        ("split_between_ids", [1], "invalid_type"),
        ("split_between_ids", ["ana"], "invalid_format"),
        ("split_between_ids", ["ana"] * 501, "too_long"),
        ("split_between_ids", [UNKNOWN_ID, UNKNOWN_ID.upper()], "duplicate"),
        ("split_between_ids", [UNKNOWN_ID], "not_in_group"),
        ("version", None, "required"),
        ("version", "1", "invalid_type"),
        ("version", 1.0, "invalid_type"),
        ("version", 1.5, "invalid_type"),
        ("version", True, "invalid_type"),
        ("version", [1], "invalid_type"),
        ("version", 0, "out_of_range"),
        ("version", -1, "out_of_range"),
        ("version", 2_147_483_648, "out_of_range"),
    ],
)
def test_rejects_invalid_edit(
    client: TestClient, group_id: str, expense: dict, field: str, value: object, code: str
) -> None:
    response = put(client, expense, **{field: value})

    assert_field_errors(response, {field: code})
    assert listed(client, group_id) == [expense]


def test_requires_every_field_but_the_split(
    client: TestClient, group_id: str, expense: dict
) -> None:
    response = client.put(url(expense), json={})

    assert_field_errors(
        response,
        {
            "description": "required",
            "amount_cents": "required",
            "paid_by_id": "required",
            "version": "required",
        },
    )
    assert response.json()["error"]["fields"][-1]["message"] == "Informe a versão da despesa."
    assert listed(client, group_id) == [expense]


@pytest.mark.parametrize("field", ["id", "group_id", "created_at", "shares"])
def test_refuses_to_edit_other_fields(
    client: TestClient, group_id: str, expense: dict, field: str
) -> None:
    response = put(client, expense, **{field: expense[field]})

    assert_field_errors(response, {field: "unknown_field"})
    assert listed(client, group_id) == [expense]


@pytest.mark.parametrize(("content", "code"), [(b"", "required"), (b"[1]", "invalid_type")])
def test_rejects_invalid_body(client: TestClient, expense: dict, content: bytes, code: str) -> None:
    response = client.put(
        url(expense), content=content, headers={"Content-Type": "application/json"}
    )

    assert_field_errors(response, {"body": code})


def test_reports_both_fields_outside_the_group(client: TestClient, expense: dict) -> None:
    response = put(client, expense, paid_by_id=UNKNOWN_ID, split_between_ids=[UNKNOWN_ID])

    assert_field_errors(
        response, {"paid_by_id": "not_in_group", "split_between_ids": "not_in_group"}
    )


# Conflito de versão


@pytest.mark.parametrize("version", [1, 3, 2_147_483_647])
def test_edit_with_another_version_changes_nothing(
    client: TestClient, group_id: str, expense: dict, version: int
) -> None:
    current = put(client, expense, description="Primeira").json()

    response = put(client, current, description="Segunda", amount_cents=1, version=version)

    assert_error(response, 409, "expense_changed")
    assert response.json()["error"]["message"] == CHANGED_MESSAGE
    assert listed(client, group_id) == [current]


@pytest.mark.parametrize("version", [1, 3, 2_147_483_647])
def test_delete_with_another_version_changes_nothing(
    client: TestClient, clean_database: Engine, group_id: str, expense: dict, version: int
) -> None:
    current = put(client, expense).json()

    response = delete(client, current, version)

    assert_error(response, 409, "expense_changed")
    assert listed(client, group_id) == [current]
    assert count_rows(clean_database) == (1, 3)


# Exclusão


def test_deletes_expense_and_its_shares(
    client: TestClient, clean_database: Engine, group_id: str, people: list[str], expense: dict
) -> None:
    other = create(client, group_id, people[1])

    response = delete(client, expense)

    assert response.status_code == 204
    assert response.content == b""
    assert listed(client, group_id) == [other]
    assert count_rows(clean_database) == (1, 3)


def test_deleting_again_answers_not_found(client: TestClient, expense: dict) -> None:
    assert delete(client, expense).status_code == 204

    again = delete(client, expense)
    edit = put(client, expense)

    assert_error(again, 404, "expense_not_found")
    assert again.json()["error"]["message"] == "Despesa não encontrada."
    assert_error(edit, 404, "expense_not_found")


@pytest.mark.parametrize(
    ("query", "code"),
    [
        ("", "required"),
        ("?outra=1", "required"),
        ("?version=", "invalid_type"),
        ("?version=abc", "invalid_type"),
        ("?version=1.5", "invalid_type"),
        ("?version=1.0", "invalid_type"),
        ("?version=1e0", "invalid_type"),
        ("?version=%2B1", "invalid_type"),
        ("?version=%201", "invalid_type"),
        ("?version=1_0", "invalid_type"),
        ("?version=%D9%A1", "invalid_type"),  # um dígito que não é de 0 a 9
        ("?version=null", "invalid_type"),
        ("?version=0", "out_of_range"),
        ("?version=-1", "out_of_range"),
        ("?version=2147483648", "out_of_range"),
        ("?version=" + "9" * 5000, "out_of_range"),
    ],
)
def test_rejects_invalid_version_in_delete(
    client: TestClient, group_id: str, expense: dict, query: str, code: str
) -> None:
    response = client.delete(url(expense) + query)

    assert_field_errors(response, {"version": code})
    assert listed(client, group_id) == [expense]


def test_delete_ignores_unknown_query_parameters(client: TestClient, expense: dict) -> None:
    response = client.delete(url(expense) + "?version=1&outra=x")

    assert response.status_code == 204


# Não encontrado e ordem de verificação


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
@pytest.mark.parametrize("target", ["unknown", "from_another_group"])
def test_expense_not_found(
    client: TestClient, group_id: str, expense: dict, method: str, target: str
) -> None:
    other = client.post("/groups", json={"name": "Outro"}).json()["id"]
    (stranger,) = add_participants(client, other, "Ana")
    elsewhere = create(client, other, stranger)
    wanted = UNKNOWN_ID if target == "unknown" else elsewhere["id"]
    address = f"/groups/{group_id}/expenses/{wanted}"

    response = client.request(
        method,
        address + ("?version=1" if method == "DELETE" else ""),
        json=edit_body(expense) if method == "PUT" else None,
    )

    assert_error(response, 404, "expense_not_found")
    assert listed(client, group_id) == [expense]
    assert listed(client, other) == [elsewhere]


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
def test_group_is_checked_before_the_expense(
    client: TestClient, expense: dict, method: str
) -> None:
    response = client.request(
        method,
        f"/groups/{UNKNOWN_ID}/expenses/{expense['id']}?version=1",
        json=edit_body(expense) if method == "PUT" else None,
    )

    assert_error(response, 404, "group_not_found")


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
def test_identifiers_must_be_uuids(client: TestClient, expense: dict, method: str) -> None:
    response = client.request(
        method,
        "/groups/abc/expenses/123?version=1",
        json=edit_body(expense) if method == "PUT" else None,
    )

    assert_field_errors(response, {"group_id": "invalid_format", "expense_id": "invalid_format"})
    assert [item["message"] for item in response.json()["error"]["fields"]] == [
        "O identificador do grupo precisa ser um UUID.",
        "O identificador da despesa precisa ser um UUID.",
    ]


def test_format_is_checked_before_existence(client: TestClient, expense: dict) -> None:
    address = f"/groups/{UNKNOWN_ID}/expenses/{UNKNOWN_ID}"

    edit = client.put(address, json=edit_body(expense, amount_cents=0))
    removal = client.delete(address)

    assert_field_errors(edit, {"amount_cents": "out_of_range"})
    assert_field_errors(removal, {"version": "required"})


def test_expense_is_checked_before_membership_and_version(
    client: TestClient, group_id: str, expense: dict
) -> None:
    response = client.put(
        f"/groups/{group_id}/expenses/{UNKNOWN_ID}",
        json=edit_body(expense, paid_by_id=UNKNOWN_ID, version=9),
    )

    assert_error(response, 404, "expense_not_found")


def test_membership_is_checked_before_version(client: TestClient, expense: dict) -> None:
    response = put(client, expense, paid_by_id=UNKNOWN_ID, version=9)

    assert_field_errors(response, {"paid_by_id": "not_in_group"})


@pytest.mark.parametrize("method", ["GET", "POST", "PATCH"])
def test_single_expense_only_accepts_put_and_delete(
    client: TestClient, expense: dict, method: str
) -> None:
    assert_error(client.request(method, url(expense)), 405, "method_not_allowed")


# Saldos refletem o estado atual


def test_balances_follow_every_change(client: TestClient, group_id: str, people: list[str]) -> None:
    a, b, c = people

    def state() -> tuple[list[int], list[tuple[str, str, int]]]:
        body = client.get(f"/groups/{group_id}/balances").json()
        return (
            [item["balance_cents"] for item in body["balances"]],
            [
                (t["from_participant_id"], t["to_participant_id"], t["amount_cents"])
                for t in body["transfers"]
            ],
        )

    assert state() == ([0, 0, 0], [])
    expense = create(client, group_id, a, amount_cents=3000)
    assert state() == ([2000, -1000, -1000], [(b, a, 1000), (c, a, 1000)])
    expense = put(client, expense, amount_cents=900).json()
    assert state() == ([600, -300, -300], [(b, a, 300), (c, a, 300)])
    expense = put(client, expense, paid_by_id=b, split_between_ids=[a, c]).json()
    assert state() == ([-450, 900, -450], [(a, b, 450), (c, b, 450)])
    assert delete(client, expense).status_code == 204
    assert state() == ([0, 0, 0], [])


# Concorrência e transação


def wait_for_blocked(engine: Engine, count: int) -> None:
    """Espera haver `count` conexões do banco de testes paradas em um bloqueio."""
    query = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    deadline = time.monotonic() + 15
    while True:
        with engine.connect() as connection:
            blocked = connection.scalar(query)
        if blocked >= count:
            return
        assert time.monotonic() < deadline, f"só {blocked} requisição(ões) bloqueada(s)"
        time.sleep(0.02)


def run_together(engine: Engine, expense: dict, *requests: Callable) -> list:
    """Segura o bloqueio da linha até todas as requisições estarem esperando por ele.

    Assim as duas leem a mesma versão ao mesmo tempo, sem depender de sorte.
    """
    with ThreadPoolExecutor(max_workers=len(requests)) as pool:
        with engine.connect() as holder:
            transaction = holder.begin()
            holder.execute(
                text("SELECT id FROM expenses WHERE id = :id FOR UPDATE"), {"id": expense["id"]}
            )
            futures = [pool.submit(request) for request in requests]
            try:
                wait_for_blocked(engine, len(requests))
            finally:
                transaction.rollback()
        return [future.result(timeout=30) for future in futures]


def test_two_edits_of_the_same_version(
    client: TestClient, clean_database: Engine, group_id: str, expense: dict
) -> None:
    first, second = run_together(
        clean_database,
        expense,
        lambda: put(client, expense, description="Primeira", amount_cents=100),
        lambda: put(client, expense, description="Segunda", amount_cents=200),
    )

    winner, loser = sorted((first, second), key=lambda response: response.status_code)
    assert (winner.status_code, loser.status_code) == (200, 409)
    assert_error(loser, 409, "expense_changed")
    assert listed(client, group_id) == [winner.json()]
    assert winner.json()["version"] == 2
    assert count_rows(clean_database) == (1, 3)


def test_edit_and_delete_of_the_same_version(
    client: TestClient, clean_database: Engine, group_id: str, expense: dict
) -> None:
    edit, removal = run_together(
        clean_database,
        expense,
        lambda: put(client, expense, amount_cents=100),
        lambda: delete(client, expense),
    )

    # Vale só a primeira a conseguir o bloqueio.
    if edit.status_code == 200:
        assert_error(removal, 409, "expense_changed")
        assert listed(client, group_id) == [edit.json()]
    else:
        assert removal.status_code == 204
        assert_error(edit, 404, "expense_not_found")
        assert count_rows(clean_database) == (0, 0)


def test_two_deletes_of_the_same_version(
    client: TestClient, clean_database: Engine, expense: dict
) -> None:
    responses = run_together(
        clean_database,
        expense,
        lambda: delete(client, expense),
        lambda: delete(client, expense),
    )

    assert sorted(response.status_code for response in responses) == [204, 404]
    assert count_rows(clean_database) == (0, 0)


def test_many_simultaneous_edits_accept_only_one(
    client: TestClient, group_id: str, expense: dict
) -> None:
    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(
            pool.map(lambda amount: put(client, expense, amount_cents=amount), range(1, 17))
        )

    assert sorted(response.status_code for response in responses) == [200] + [409] * 15
    (winner,) = [response.json() for response in responses if response.status_code == 200]
    assert listed(client, group_id) == [winner]


def test_failed_edit_keeps_the_old_shares(
    client: TestClient, group_id: str, expense: dict, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Falha depois de as partes antigas já terem sido apagadas na transação.
    monkeypatch.setattr(expenses_service, "split_evenly", lambda total, count: [1, 1, -1])

    response = put(client, expense, amount_cents=1)

    assert_error(response, 500, "internal_error")
    assert listed(client, group_id) == [expense]


def test_failed_delete_keeps_the_shares(
    client: TestClient, clean_database: Engine, group_id: str, expense: dict
) -> None:
    with clean_database.begin() as connection:
        connection.execute(
            text(
                "CREATE FUNCTION refuse_delete() RETURNS trigger LANGUAGE plpgsql "
                "AS $$ BEGIN RAISE EXCEPTION 'recusado pelo teste'; END $$"
            )
        )
        connection.execute(
            text(
                "CREATE TRIGGER refuse_delete BEFORE DELETE ON expenses "
                "FOR EACH ROW EXECUTE FUNCTION refuse_delete()"
            )
        )
    try:
        response = delete(client, expense)
    finally:
        with clean_database.begin() as connection:
            connection.execute(text("DROP TRIGGER refuse_delete ON expenses"))
            connection.execute(text("DROP FUNCTION refuse_delete"))

    assert_error(response, 500, "internal_error")
    assert listed(client, group_id) == [expense]

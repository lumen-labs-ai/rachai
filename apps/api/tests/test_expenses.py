import json
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, event, text

from app.db import get_engine
from app.services import expenses as expenses_service
from tests.helpers import add_participants, assert_error, assert_field_errors, assert_utc

UNKNOWN_ID = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"


def insert_participants(
    engine: Engine, group_id: str, ids: list[uuid.UUID], created_at: str = "2026-01-01T00:00:00Z"
) -> list[str]:
    """Grava direto no banco: muitos de uma vez, ou todos com o mesmo `created_at`."""
    statement = text(
        "INSERT INTO participants (id, group_id, name, created_at) "
        "VALUES (:id, :group_id, :name, :created_at)"
    )
    with engine.begin() as connection:
        connection.execute(
            statement,
            [
                {"id": i, "group_id": group_id, "name": str(i), "created_at": created_at}
                for i in ids
            ],
        )
    return [str(i) for i in ids]


@pytest.fixture
def people(client: TestClient, group_id: str) -> list[str]:
    """Três participantes, na ordem de inclusão: A, B e C."""
    return add_participants(client, group_id, "Ana", "Bia", "Caio")


def body(payer: str, **changes: object) -> dict[str, object]:
    return {"description": "Mercado", "amount_cents": 1000, "paid_by_id": payer, **changes}


def post(client: TestClient, group_id: str, payload: object):
    return client.post(f"/groups/{group_id}/expenses", json=payload)


def listed(client: TestClient, group_id: str) -> list[dict]:
    response = client.get(f"/groups/{group_id}/expenses")
    assert response.status_code == 200
    return response.json()["items"]


def parts(expense: dict) -> list[tuple[str, int]]:
    return [(share["participant_id"], share["share_cents"]) for share in expense["shares"]]


# Caminho feliz


def test_creates_expense_split_between_everyone(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    a, b, c = people

    response = post(client, group_id, body(a))

    assert response.status_code == 201
    expense = response.json()
    assert set(expense) == {
        "id",
        "group_id",
        "description",
        "amount_cents",
        "paid_by_id",
        "shares",
        "created_at",
    }
    assert uuid.UUID(expense["id"]).version == 4
    assert expense["group_id"] == group_id
    assert expense["description"] == "Mercado"
    assert expense["amount_cents"] == 1000
    assert expense["paid_by_id"] == a
    assert expense["shares"] == [
        {"participant_id": a, "share_cents": 334},
        {"participant_id": b, "share_cents": 333},
        {"participant_id": c, "share_cents": 333},
    ]
    assert_utc(expense["created_at"])
    assert listed(client, group_id) == [expense]


@pytest.mark.parametrize(
    ("total", "sent", "expected"),
    [
        # A tabela do contrato: posições na ordem de inclusão (A=0, B=1...).
        (1000, [0, 1, 2], {0: 334, 1: 333, 2: 333}),
        (1000, [2, 1, 0], {0: 334, 1: 333, 2: 333}),
        (1001, [0, 1, 2], {0: 334, 1: 334, 2: 333}),
        (999, [0, 1, 2], {0: 333, 1: 333, 2: 333}),
        (100, [0, 1, 2, 3, 4, 5, 6], {0: 15, 1: 15, 2: 14, 3: 14, 4: 14, 5: 14, 6: 14}),
        (1000, [2, 1], {1: 500, 2: 500}),
        (1, [0, 1, 2], {0: 1, 1: 0, 2: 0}),
        (5000, [0], {0: 5000}),
        # As sobras seguem a ordem do grupo, não a da requisição.
        (1001, [6, 3, 1], {1: 334, 3: 334, 6: 333}),
        (1, [5, 4], {4: 1, 5: 0}),
    ],
)
def test_leftover_cents_follow_the_order_of_inclusion(
    client: TestClient, group_id: str, total: int, sent: list[int], expected: dict[int, int]
) -> None:
    ids = add_participants(client, group_id, *"ABCDEFG")
    payload = body(ids[0], amount_cents=total, split_between_ids=[ids[i] for i in sent])

    response = post(client, group_id, payload)

    assert response.status_code == 201
    assert parts(response.json()) == [(ids[i], share) for i, share in expected.items()]
    assert parts(listed(client, group_id)[0]) == parts(response.json())


def test_shares_add_up_to_the_total_from_1_to_10_people(client: TestClient, group_id: str) -> None:
    ids = add_participants(client, group_id, *"ABCDEFGHIJ")
    totals = [1, 2, 7, 99, 100, 101, 1000, 1001, 12_345, 99_999_999, 100_000_000]

    for count in range(1, 11):
        for total in totals:
            chosen = ids[:count][::-1]
            payload = body(ids[0], amount_cents=total, split_between_ids=chosen)
            response = post(client, group_id, payload)

            assert response.status_code == 201
            shares = [share for _, share in parts(response.json())]
            assert len(shares) == count
            assert sum(shares) == total == response.json()["amount_cents"]

    stored = listed(client, group_id)
    assert len(stored) == 10 * len(totals)
    assert all(sum(share for _, share in parts(e)) == e["amount_cents"] for e in stored)


def test_breaks_inclusion_ties_by_participant_id(
    client: TestClient, clean_database: Engine, group_id: str
) -> None:
    ids = [uuid.UUID(int=number) for number in (3, 1, 2)]
    insert_participants(clean_database, group_id, ids)
    first, second, third = [str(i) for i in sorted(ids)]

    response = post(client, group_id, body(third, amount_cents=1))

    assert parts(response.json()) == [(first, 1), (second, 0), (third, 0)]
    assert listed(client, group_id)[0] == response.json()


def test_payer_may_stay_out_of_the_split(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    a, b, c = people

    response = post(client, group_id, body(a, split_between_ids=[b, c]))

    assert response.status_code == 201
    assert response.json()["paid_by_id"] == a
    assert parts(response.json()) == [(b, 500), (c, 500)]


def test_accepts_uppercase_ids_and_answers_lowercase(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    a, b, _ = people
    payload = body(a.upper(), split_between_ids=[b.upper()])

    response = client.post(f"/groups/{group_id.upper()}/expenses", json=payload)

    assert response.status_code == 201
    assert response.json()["group_id"] == group_id
    assert response.json()["paid_by_id"] == a
    assert parts(response.json()) == [(b, 1000)]


def test_new_participant_does_not_change_old_expense(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    before = post(client, group_id, body(people[0])).json()

    (newcomer,) = add_participants(client, group_id, "Duda")

    assert listed(client, group_id) == [before]
    after = post(client, group_id, body(newcomer)).json()
    assert parts(after) == [(person, 250) for person in [*people, newcomer]]
    assert listed(client, group_id) == [after, before]


def test_split_limit_applies_to_the_list_not_to_the_group(
    client: TestClient, clean_database: Engine, group_id: str
) -> None:
    ids = insert_participants(
        clean_database, group_id, [uuid.UUID(int=number) for number in range(1, 502)]
    )

    everyone = post(client, group_id, body(ids[0], amount_cents=1000))
    at_limit = post(client, group_id, body(ids[0], split_between_ids=ids[:500]))
    above = post(client, group_id, body(ids[0], split_between_ids=ids))

    assert everyone.status_code == 201
    assert parts(everyone.json()) == list(zip(ids, [2] * 499 + [1] * 2, strict=True))
    assert at_limit.status_code == 201
    assert len(at_limit.json()["shares"]) == 500
    assert sum(share for _, share in parts(at_limit.json())) == 1000
    assert_field_errors(above, {"split_between_ids": "too_long"})


# Descrição e valor


@pytest.mark.parametrize(
    ("sent", "saved"),
    [
        ("  Jantar \t\n  de   sa\u0301bado ", "Jantar de sábado"),
        ("a" * 100, "a" * 100),
        ("\U0001f355" * 100, "\U0001f355" * 100),
    ],
)
def test_normalizes_description(
    client: TestClient, group_id: str, people: list[str], sent: str, saved: str
) -> None:
    response = post(client, group_id, body(people[0], description=sent))

    assert response.status_code == 201
    assert response.json()["description"] == saved


def test_accepts_repeated_description(client: TestClient, group_id: str, people: list[str]) -> None:
    first = post(client, group_id, body(people[0]))
    second = post(client, group_id, body(people[0]))

    assert (first.status_code, second.status_code) == (201, 201)
    assert len(listed(client, group_id)) == 2


@pytest.mark.parametrize("amount", [1, 1250, 100_000_000])
def test_accepts_amount(client: TestClient, group_id: str, people: list[str], amount: int) -> None:
    response = post(client, group_id, body(people[0], amount_cents=amount))

    assert response.status_code == 201
    assert type(response.json()["amount_cents"]) is int
    assert response.json()["amount_cents"] == amount


@pytest.mark.parametrize(
    ("field", "value", "code"),
    [
        ("description", "", "required"),
        ("description", "   ", "required"),
        ("description", None, "required"),
        ("description", 10, "invalid_type"),
        ("description", ["Mercado"], "invalid_type"),
        ("description", "a" * 101, "too_long"),
        ("description", "Mercado\u200b", "invalid_characters"),
        ("description", "Mercado\x00", "invalid_characters"),
        ("description", "\u0301", "invalid_characters"),
        ("amount_cents", 0, "out_of_range"),
        ("amount_cents", -100, "out_of_range"),
        ("amount_cents", 100_000_001, "out_of_range"),
        ("amount_cents", 10**30, "out_of_range"),
        ("amount_cents", 12.5, "invalid_type"),
        ("amount_cents", 1250.0, "invalid_type"),
        ("amount_cents", "1250", "invalid_type"),
        ("amount_cents", True, "invalid_type"),
        ("amount_cents", False, "invalid_type"),
        ("amount_cents", [1250], "invalid_type"),
        ("amount_cents", None, "required"),
        ("paid_by_id", None, "required"),
        ("paid_by_id", "", "required"),
        ("paid_by_id", "   ", "required"),
        ("paid_by_id", 1, "invalid_type"),
        ("paid_by_id", [UNKNOWN_ID], "invalid_type"),
        ("paid_by_id", "ana", "invalid_format"),
        ("paid_by_id", UNKNOWN_ID, "not_in_group"),
    ],
)
def test_rejects_invalid_field(
    client: TestClient,
    group_id: str,
    people: list[str],
    field: str,
    value: object,
    code: str,
) -> None:
    response = post(client, group_id, body(people[0], **{field: value}))

    assert_field_errors(response, {field: code})
    assert listed(client, group_id) == []


@pytest.mark.parametrize("raw", ["1e3", "1250.00", "1e400", "NaN"])
def test_rejects_amount_written_as_decimal(
    client: TestClient, group_id: str, people: list[str], raw: str
) -> None:
    content = json.dumps(body(people[0])).replace("1000", raw)

    response = client.post(
        f"/groups/{group_id}/expenses",
        content=content,
        headers={"Content-Type": "application/json"},
    )

    assert_field_errors(response, {"amount_cents": "invalid_type"})


def test_explains_field_errors_in_portuguese(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    response = post(client, group_id, body(people[0], description="a" * 101, amount_cents=0))

    assert [item["message"] for item in response.json()["error"]["fields"]] == [
        "A descrição pode ter no máximo 100 caracteres.",
        "O valor precisa ir de R$ 0,01 a R$ 1.000.000,00.",
    ]


def test_reports_all_missing_fields(client: TestClient, group_id: str) -> None:
    response = post(client, group_id, {})

    assert_field_errors(
        response,
        {"description": "required", "amount_cents": "required", "paid_by_id": "required"},
    )
    assert [item["message"] for item in response.json()["error"]["fields"]] == [
        "Informe a descrição.",
        "Informe o valor.",
        "Informe quem pagou.",
    ]


@pytest.mark.parametrize("field", ["created_at", "shares", "date", "name"])
def test_rejects_unknown_field(
    client: TestClient, group_id: str, people: list[str], field: str
) -> None:
    response = post(client, group_id, body(people[0], **{field: "x"}))

    assert_field_errors(response, {field: "unknown_field"})


@pytest.mark.parametrize(("payload", "code"), [([], "invalid_type"), ("Mercado", "invalid_type")])
def test_rejects_body_that_is_not_an_object(
    client: TestClient, group_id: str, payload: object, code: str
) -> None:
    assert_field_errors(post(client, group_id, payload), {"body": code})


# Entre quem dividir


@pytest.mark.parametrize(
    ("value", "code"),
    [
        (None, "required"),
        ([], "required"),
        ("todos", "invalid_type"),
        (UNKNOWN_ID, "invalid_type"),
        ({}, "invalid_type"),
        (1, "invalid_type"),
        ([1], "invalid_type"),
        ([None], "invalid_type"),
        ([[UNKNOWN_ID]], "invalid_type"),
        (["ana"], "invalid_format"),
        ([""], "invalid_format"),
        # Item a item, na ordem enviada: vale o primeiro problema.
        (["ana", 1], "invalid_format"),
        ([1, "ana"], "invalid_type"),
        # Item inválido antes de repetido; tamanho antes dos itens.
        ([UNKNOWN_ID, UNKNOWN_ID, "ana"], "invalid_format"),
        (["ana"] * 501, "too_long"),
        ([UNKNOWN_ID] * 501, "too_long"),
        ([UNKNOWN_ID] * 500, "duplicate"),
        ([UNKNOWN_ID, UNKNOWN_ID], "duplicate"),
        ([UNKNOWN_ID, UNKNOWN_ID.upper()], "duplicate"),
        ([UNKNOWN_ID], "not_in_group"),
    ],
)
def test_rejects_invalid_split(
    client: TestClient, group_id: str, people: list[str], value: object, code: str
) -> None:
    response = post(client, group_id, body(people[0], split_between_ids=value))

    assert_field_errors(response, {"split_between_ids": code})
    assert listed(client, group_id) == []


def test_rejects_repeated_participant(client: TestClient, group_id: str, people: list[str]) -> None:
    a, b, _ = people

    response = post(client, group_id, body(a, split_between_ids=[a, b, a.upper()]))

    assert_field_errors(response, {"split_between_ids": "duplicate"})


@pytest.mark.parametrize("field", ["paid_by_id", "split_between_ids"])
def test_rejects_participant_of_another_group(
    client: TestClient, group_id: str, people: list[str], field: str
) -> None:
    other = client.post("/groups", json={"name": "Outro"}).json()["id"]
    (stranger,) = add_participants(client, other, "Ana")
    value = stranger if field == "paid_by_id" else [people[0], stranger]

    response = post(client, group_id, body(people[0], **{field: value}))

    assert_field_errors(response, {field: "not_in_group"})
    assert listed(client, group_id) == []
    assert listed(client, other) == []


def test_reports_both_fields_outside_the_group(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    response = post(client, group_id, body(UNKNOWN_ID, split_between_ids=[UNKNOWN_ID]))

    assert response.status_code == 400
    assert response.json() == {  # o exemplo do contrato
        "error": {
            "code": "validation_error",
            "message": "Dados inválidos.",
            "fields": [
                {
                    "field": "paid_by_id",
                    "code": "not_in_group",
                    "message": "Quem pagou precisa ser participante do grupo.",
                },
                {
                    "field": "split_between_ids",
                    "code": "not_in_group",
                    "message": "Escolha somente participantes do grupo.",
                },
            ],
        }
    }


def test_group_without_participants_accepts_no_expense(client: TestClient, group_id: str) -> None:
    everyone = post(client, group_id, body(UNKNOWN_ID))
    chosen = post(client, group_id, body(UNKNOWN_ID, split_between_ids=[UNKNOWN_ID]))

    assert_field_errors(everyone, {"paid_by_id": "not_in_group"})
    assert_field_errors(chosen, {"paid_by_id": "not_in_group", "split_between_ids": "not_in_group"})
    assert listed(client, group_id) == []


# Ordem de verificação


@pytest.mark.parametrize("method", ["GET", "POST"])
def test_unknown_group(client: TestClient, method: str) -> None:
    response = client.request(
        method,
        f"/groups/{UNKNOWN_ID}/expenses",
        json=body(UNKNOWN_ID, split_between_ids=[UNKNOWN_ID]) if method == "POST" else None,
    )

    assert_error(response, 404, "group_not_found")


@pytest.mark.parametrize("method", ["GET", "POST"])
def test_group_id_must_be_uuid(client: TestClient, method: str) -> None:
    response = client.request(
        method,
        "/groups/abc/expenses",
        json=body(UNKNOWN_ID) if method == "POST" else None,
    )

    assert_field_errors(response, {"group_id": "invalid_format"})


def test_format_is_checked_before_the_group_exists(client: TestClient) -> None:
    response = post(client, UNKNOWN_ID, body(UNKNOWN_ID, amount_cents=0))

    assert_field_errors(response, {"amount_cents": "out_of_range"})


def test_format_is_checked_before_membership(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    response = post(client, group_id, body(UNKNOWN_ID, amount_cents="10"))

    assert_field_errors(response, {"amount_cents": "invalid_type"})


# Lista


def test_lists_no_expenses(client: TestClient, group_id: str) -> None:
    response = client.get(f"/groups/{group_id}/expenses")

    assert response.status_code == 200
    assert response.json() == {"items": []}


def test_lists_only_the_group_expenses_from_newest_to_oldest(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    other = client.post("/groups", json={"name": "Outro"}).json()["id"]
    (stranger,) = add_participants(client, other, "Ana")
    created = [post(client, group_id, body(people[0], description=name)).json() for name in "ABC"]
    elsewhere = post(client, other, body(stranger)).json()

    assert listed(client, group_id) == created[::-1]
    assert listed(client, other) == [elsewhere]


def test_breaks_list_ties_by_id(
    client: TestClient, clean_database: Engine, group_id: str, people: list[str]
) -> None:
    ids = [uuid.UUID(int=number) for number in (3, 1, 2)]
    with clean_database.begin() as connection:
        for expense_id in ids:
            connection.execute(
                text(
                    "INSERT INTO expenses "
                    "(id, group_id, paid_by_id, description, amount_cents, created_at) "
                    "VALUES (:id, :group_id, :paid_by, 'Empate', 1, '2026-12-01T14:30:00Z')"
                ),
                {"id": expense_id, "group_id": group_id, "paid_by": people[0]},
            )

    assert [item["id"] for item in listed(client, group_id)] == [str(i) for i in sorted(ids)]


def test_list_does_not_query_once_per_expense(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    def count_queries() -> int:
        statements: list[str] = []

        def record(connection, cursor, statement, *args) -> None:
            statements.append(statement)

        event.listen(get_engine(), "before_cursor_execute", record)
        try:
            listed(client, group_id)
        finally:
            event.remove(get_engine(), "before_cursor_execute", record)
        return len(statements)

    post(client, group_id, body(people[0]))
    with_one = count_queries()
    for _ in range(5):
        post(client, group_id, body(people[0]))

    assert count_queries() == with_one == 3  # grupo, despesas e partes


def test_list_reads_a_single_snapshot_of_the_database(
    client: TestClient, clean_database: Engine, group_id: str, people: list[str]
) -> None:
    created = post(client, group_id, body(people[0], split_between_ids=[people[1]])).json()
    changed = []

    def change_in_between(connection, cursor, statement, *args) -> None:
        # Logo depois de ler as despesas e antes de ler as partes.
        if "FROM expenses" not in statement or changed:
            return
        changed.append(True)
        with clean_database.begin() as other:
            parameters = {"id": created["id"]}
            other.execute(text("UPDATE expenses SET amount_cents = 5 WHERE id = :id"), parameters)
            other.execute(
                text("UPDATE expense_shares SET share_cents = 5 WHERE expense_id = :id"),
                parameters,
            )

    event.listen(get_engine(), "after_cursor_execute", change_in_between)
    try:
        during = listed(client, group_id)
    finally:
        event.remove(get_engine(), "after_cursor_execute", change_in_between)

    assert changed
    assert during == [created]
    assert listed(client, group_id)[0]["amount_cents"] == 5


# Transação e rotas que não existem


def test_saves_nothing_when_a_share_fails(
    client: TestClient,
    clean_database: Engine,
    group_id: str,
    people: list[str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # A última parte viola a restrição do banco depois de a despesa e as outras entrarem.
    monkeypatch.setattr(expenses_service, "split_evenly", lambda total, count: [500, 501, -1])

    response = post(client, group_id, body(people[0]))

    assert_error(response, 500, "internal_error")
    with clean_database.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM expenses")) == 0
        assert connection.scalar(text("SELECT count(*) FROM expense_shares")) == 0


def test_has_no_edit_or_delete_routes(client: TestClient, group_id: str, people: list[str]) -> None:
    expense = post(client, group_id, body(people[0])).json()

    for method in ("PUT", "PATCH", "DELETE"):
        collection = client.request(method, f"/groups/{group_id}/expenses")
        item = client.request(method, f"/groups/{group_id}/expenses/{expense['id']}")

        assert_error(collection, 405, "method_not_allowed")
        assert_error(item, 404, "not_found")
    assert listed(client, group_id) == [expense]

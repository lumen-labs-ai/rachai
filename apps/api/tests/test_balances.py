import random
import uuid
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, event, text

from app.db import get_engine
from tests.helpers import add_participants, assert_error, assert_field_errors

UNKNOWN_ID = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"


def add_expense(
    client: TestClient, group_id: str, payer: str, amount: int, split: list[str] | None = None
) -> dict:
    body: dict[str, object] = {
        "description": "Mercado",
        "amount_cents": amount,
        "paid_by_id": payer,
    }
    if split is not None:
        body["split_between_ids"] = split
    response = client.post(f"/groups/{group_id}/expenses", json=body)
    assert response.status_code == 201
    return response.json()


def balances(client: TestClient, group_id: str) -> dict:
    response = client.get(f"/groups/{group_id}/balances")
    assert response.status_code == 200
    return response.json()


def row(person: str, paid: int, share: int) -> dict:
    """A linha de quem não fez nem recebeu pagamentos."""
    return {
        "participant_id": person,
        "paid_cents": paid,
        "share_cents": share,
        "sent_cents": 0,
        "received_cents": 0,
        "balance_cents": paid - share,
    }


def transfer(debtor: str, creditor: str, amount: int) -> dict:
    return {"from_participant_id": debtor, "to_participant_id": creditor, "amount_cents": amount}


def count_selects(action: Callable[[], object]) -> list[str]:
    """As consultas feitas pela ação. A primeira é a conferência da sessão."""
    statements: list[str] = []

    def record(connection, cursor, statement, *args) -> None:
        statements.append(statement)

    event.listen(get_engine(), "before_cursor_execute", record)
    try:
        action()
    finally:
        event.remove(get_engine(), "before_cursor_execute", record)
    assert all(statement.lstrip().startswith("SELECT") for statement in statements), statements
    return statements


def test_contract_example(client: TestClient, group_id: str) -> None:
    a, b, c = add_participants(client, group_id, "A", "B", "C")
    add_expense(client, group_id, a, 3000)

    assert balances(client, group_id) == {
        "balances": [row(a, 3000, 1000), row(b, 0, 1000), row(c, 0, 1000)],
        "transfers": [transfer(b, a, 1000), transfer(c, a, 1000)],
    }


def test_contract_route_example(client: TestClient, group_id: str) -> None:
    a, b, c = add_participants(client, group_id, "A", "B", "C")
    add_expense(client, group_id, a, 1000)
    add_expense(client, group_id, b, 2500, [a, b])

    assert balances(client, group_id) == {
        "balances": [row(a, 1000, 1584), row(b, 2500, 1583), row(c, 0, 333)],
        "transfers": [transfer(a, b, 584), transfer(c, b, 333)],
    }


def test_group_without_participants(client: TestClient, group_id: str) -> None:
    assert balances(client, group_id) == {"balances": [], "transfers": []}


def test_group_without_expenses(client: TestClient, group_id: str) -> None:
    a, b = add_participants(client, group_id, "A", "B")

    assert balances(client, group_id) == {
        "balances": [row(a, 0, 0), row(b, 0, 0)],
        "transfers": [],
    }


def test_group_with_a_single_participant(client: TestClient, group_id: str) -> None:
    (a,) = add_participants(client, group_id, "A")
    add_expense(client, group_id, a, 999)

    assert balances(client, group_id) == {"balances": [row(a, 999, 999)], "transfers": []}


def test_every_expense_paid_by_the_same_person(client: TestClient, group_id: str) -> None:
    a, b, c = add_participants(client, group_id, "A", "B", "C")
    for amount in (1000, 1, 2):
        add_expense(client, group_id, a, amount)

    assert balances(client, group_id) == {
        # 1000 -> 334, 333, 333; 1 -> 1, 0, 0; 2 -> 1, 1, 0
        "balances": [row(a, 1003, 336), row(b, 0, 334), row(c, 0, 333)],
        "transfers": [transfer(b, a, 334), transfer(c, a, 333)],
    }


def test_payer_out_of_the_split(client: TestClient, group_id: str) -> None:
    a, b, c = add_participants(client, group_id, "A", "B", "C")
    add_expense(client, group_id, a, 1000, [b, c])

    assert balances(client, group_id) == {
        "balances": [row(a, 1000, 0), row(b, 0, 500), row(c, 0, 500)],
        "transfers": [transfer(b, a, 500), transfer(c, a, 500)],
    }


def test_includes_settled_and_late_participants_in_the_order_of_inclusion(
    client: TestClient, group_id: str
) -> None:
    a, b = add_participants(client, group_id, "A", "B")
    add_expense(client, group_id, b, 500, [b])
    (c,) = add_participants(client, group_id, "C")

    assert balances(client, group_id) == {
        "balances": [row(a, 0, 0), row(b, 500, 500), row(c, 0, 0)],
        "transfers": [],
    }


def test_breaks_ties_by_who_joined_first(client: TestClient, group_id: str) -> None:
    a, b, c, d = add_participants(client, group_id, "A", "B", "C", "D")
    add_expense(client, group_id, b, 500, [d])
    add_expense(client, group_id, a, 500, [c])

    assert balances(client, group_id)["transfers"] == [transfer(c, a, 500), transfer(d, b, 500)]


@pytest.mark.parametrize("count", range(1, 11))
def test_balances_add_up_to_zero(client: TestClient, group_id: str, count: int) -> None:
    people = add_participants(client, group_id, *"ABCDEFGHIJ"[:count])
    source = random.Random(count)
    expenses = [
        add_expense(
            client,
            group_id,
            source.choice(people),
            source.choice([1, 2, 100, 999, 1000, source.randint(1, 100_000_000)]),
            source.sample(people, source.randint(1, count)),
        )
        for _ in range(12)
    ]

    result = balances(client, group_id)

    assert [item["participant_id"] for item in result["balances"]] == people
    for item in result["balances"]:
        person = item["participant_id"]
        paid = sum(e["amount_cents"] for e in expenses if e["paid_by_id"] == person)
        share = sum(
            s["share_cents"] for e in expenses for s in e["shares"] if s["participant_id"] == person
        )
        assert item == row(person, paid, share)
        assert all(type(value) is int for key, value in item.items() if key != "participant_id")
    assert sum(item["balance_cents"] for item in result["balances"]) == 0
    left = {item["participant_id"]: item["balance_cents"] for item in result["balances"]}
    for item in result["transfers"]:
        left[item["from_participant_id"]] += item["amount_cents"]
        left[item["to_participant_id"]] -= item["amount_cents"]
    assert set(left.values()) == {0}
    assert len(result["transfers"]) <= count - 1
    assert balances(client, group_id) == result


def test_only_counts_the_group_expenses(client: TestClient, group_id: str) -> None:
    (a,) = add_participants(client, group_id, "A")
    other = client.post("/groups", json={"name": "Outro"}).json()["id"]
    x, y = add_participants(client, other, "X", "Y")
    add_expense(client, other, x, 1000)

    assert balances(client, group_id) == {"balances": [row(a, 0, 0)], "transfers": []}
    assert balances(client, other)["transfers"] == [transfer(y, x, 500)]


def test_totals_may_exceed_the_limit_of_one_expense(
    client: TestClient, clean_database: Engine, group_id: str
) -> None:
    a, b = add_participants(client, group_id, "A", "B")
    # 100 despesas do valor máximo, divididas com B: passa de 32 bits.
    for _ in range(100):
        add_expense(client, group_id, a, 100_000_000, [b])

    result = balances(client, group_id)

    assert result["balances"] == [row(a, 10_000_000_000, 0), row(b, 0, 10_000_000_000)]
    assert result["transfers"] == [transfer(b, a, 10_000_000_000)]


def test_always_uses_six_queries(client: TestClient, group_id: str) -> None:
    def measure() -> int:
        session_check, *queries = count_selects(lambda: balances(client, group_id))
        assert "JOIN sessions" in session_check
        assert not any("sessions" in query for query in queries)
        return len(queries)

    without_participants = measure()
    people = add_participants(client, group_id, "A", "B", "C")
    without_expenses = measure()
    add_expense(client, group_id, people[0], 100)
    with_one = measure()
    for _ in range(20):
        add_expense(client, group_id, people[1], 100)

    with_many = measure()
    body = {"from_participant_id": people[0], "to_participant_id": people[1], "amount_cents": 1}
    assert client.post(f"/groups/{group_id}/payments", json=body).status_code == 201

    counts = [without_participants, without_expenses, with_one, with_many, measure()]
    assert counts == [6] * 5


def test_reading_writes_nothing(client: TestClient, clean_database: Engine, group_id: str) -> None:
    (a,) = add_participants(client, group_id, "A")
    add_expense(client, group_id, a, 100)

    def row_versions() -> list:
        # `xmin` muda se a linha for regravada.
        with clean_database.connect() as connection:
            return [
                connection.execute(text(f"SELECT xmin::text, * FROM {table}")).all()
                for table in ("groups", "participants", "expenses", "expense_shares", "payments")
            ]

    before = row_versions()
    count_selects(lambda: balances(client, group_id))  # só SELECT

    assert row_versions() == before


def test_reads_a_single_snapshot_of_the_database(
    client: TestClient, clean_database: Engine, group_id: str
) -> None:
    """Uma mudança confirmada no meio da leitura não aparece em só uma das somas."""
    a, b = add_participants(client, group_id, "A", "B")
    expense = add_expense(client, group_id, a, 1000, [b])
    changed = []

    def change_in_between(connection, cursor, statement, *args) -> None:
        if "sum(expenses.amount_cents)" not in statement or changed:
            return
        changed.append(True)
        with clean_database.begin() as other:
            parameters = {"id": expense["id"]}
            other.execute(
                text("UPDATE expenses SET amount_cents = 5000 WHERE id = :id"), parameters
            )
            other.execute(
                text("UPDATE expense_shares SET share_cents = 5000 WHERE expense_id = :id"),
                parameters,
            )

    event.listen(get_engine(), "after_cursor_execute", change_in_between)
    try:
        during = balances(client, group_id)
    finally:
        event.remove(get_engine(), "after_cursor_execute", change_in_between)

    assert changed
    assert during["balances"] == [row(a, 1000, 0), row(b, 0, 1000)]
    assert balances(client, group_id)["balances"] == [row(a, 5000, 0), row(b, 0, 5000)]


def test_snapshot_isolation_does_not_leak_to_other_requests(
    client: TestClient, group_id: str
) -> None:
    balances(client, group_id)

    with get_engine().connect() as connection:
        assert connection.scalar(text("SHOW transaction_isolation")) == "read committed"


def test_unknown_group(client: TestClient) -> None:
    assert_error(client.get(f"/groups/{UNKNOWN_ID}/balances"), 404, "group_not_found")


def test_group_id_must_be_uuid(client: TestClient) -> None:
    response = client.get("/groups/abc/balances")

    assert_field_errors(response, {"group_id": "invalid_format"})


def test_reads_payments_from_the_same_snapshot(
    client: TestClient, clean_database: Engine, group_id: str
) -> None:
    a, b = add_participants(client, group_id, "A", "B")
    add_expense(client, group_id, a, 1000, [b])
    changed = []

    def pay_in_between(connection, cursor, statement, *args) -> None:
        # Depois de somar os pagamentos enviados e antes de somar os recebidos.
        if "GROUP BY payments.from_participant_id" not in statement or changed:
            return
        changed.append(True)
        with clean_database.begin() as other:
            other.execute(
                text(
                    "INSERT INTO payments (id, group_id, from_participant_id, "
                    "to_participant_id, amount_cents) VALUES (:id, :group, :b, :a, 1000)"
                ),
                {"id": uuid.uuid4(), "group": group_id, "a": a, "b": b},
            )

    event.listen(get_engine(), "after_cursor_execute", pay_in_between)
    try:
        during = balances(client, group_id)
    finally:
        event.remove(get_engine(), "after_cursor_execute", pay_in_between)

    assert changed
    assert during["balances"] == [row(a, 1000, 0), row(b, 0, 1000)]
    after = balances(client, group_id)
    assert [item["balance_cents"] for item in after["balances"]] == [0, 0]


@pytest.mark.parametrize("method", ["POST", "PUT", "DELETE"])
def test_balances_are_read_only(client: TestClient, group_id: str, method: str) -> None:
    response = client.request(method, f"/groups/{group_id}/balances")

    assert_error(response, 405, "method_not_allowed")


def test_accepts_uppercase_group_id(client: TestClient, group_id: str) -> None:
    (a,) = add_participants(client, group_id, "A")

    assert balances(client, group_id.upper())["balances"] == [row(str(uuid.UUID(a)), 0, 0)]

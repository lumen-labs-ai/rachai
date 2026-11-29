"""Bloqueio da linha do grupo e acessos simultâneos (docs/ARCHITECTURE.md; ADR 0011)."""

import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, event, text

from app.db import get_engine
from tests.helpers import add_participants, assert_error, assert_field_errors

SHARE = "FOR SHARE OF groups"
EXCLUSIVE = "FOR NO KEY UPDATE OF groups"


@dataclass
class World:
    client: TestClient
    group: str
    a: str
    b: str
    unused: str
    expense: dict
    member: str

    @property
    def base(self) -> str:
        return f"/groups/{self.group}"

    def payment(self, amount: int = 1) -> dict:
        # B deve a A.
        return {"from_participant_id": self.b, "to_participant_id": self.a, "amount_cents": amount}

    def expense_body(self, payer: str) -> dict:
        return {"description": "Nova", "amount_cents": 10, "paid_by_id": payer}


@pytest.fixture
def world(client: TestClient, sign_up, group_id: str) -> World:
    sign_up("bia@exemplo.com")
    member = client.post(f"/groups/{group_id}/members", json={"email": "bia@exemplo.com"})
    a, b, unused = add_participants(client, group_id, "A", "B", "Livre")
    body = {"description": "Mercado", "amount_cents": 1000, "paid_by_id": a}
    expense = client.post(
        f"/groups/{group_id}/expenses", json={**body, "split_between_ids": [b]}
    ).json()
    return World(client, group_id, a, b, unused, expense, member.json()["user_id"])


def group_queries(action: Callable[[], object]) -> list[str]:
    """As consultas depois da conferência da sessão."""
    statements: list[str] = []

    def record(connection, cursor, statement, *args) -> None:
        statements.append(statement)

    event.listen(get_engine(), "before_cursor_execute", record)
    try:
        action()
    finally:
        event.remove(get_engine(), "before_cursor_execute", record)
    assert "JOIN sessions" in statements[0]
    return statements[1:]


def writes(world: World) -> dict[str, tuple[str, Callable]]:
    client, base = world.client, world.base
    expense = f"{base}/expenses/{world.expense['id']}"
    edit = {**world.expense_body(world.a), "version": 1}

    def cancel():
        payment = client.post(f"{base}/payments", json=world.payment()).json()
        return lambda: client.post(f"{base}/payments/{payment['id']}/cancel")

    return {
        "add_participant": (
            SHARE,
            lambda: client.post(f"{base}/participants", json={"name": "D"}),
        ),
        "edit_participant": (
            SHARE,
            lambda: client.put(f"{base}/participants/{world.a}", json={"name": "Z"}),
        ),
        "add_expense": (
            SHARE,
            lambda: client.post(f"{base}/expenses", json=world.expense_body(world.a)),
        ),
        "edit_expense": (SHARE, lambda: client.put(expense, json=edit)),
        "delete_expense": (SHARE, lambda: client.delete(expense + "?version=1")),
        "cancel_payment": (SHARE, cancel()),
        "add_member": (
            SHARE,
            lambda: client.post(f"{base}/members", json={"email": "ana@exemplo.com"}),
        ),
        "remove_member": (SHARE, lambda: client.delete(f"{base}/members/{world.member}")),
        "register_payment": (
            EXCLUSIVE,
            lambda: client.post(f"{base}/payments", json=world.payment()),
        ),
        "delete_participant": (
            EXCLUSIVE,
            lambda: client.delete(f"{base}/participants/{world.unused}"),
        ),
        "edit_group": (EXCLUSIVE, lambda: client.put(base, json={"name": "Novo"})),
        "delete_group": (EXCLUSIVE, lambda: client.delete(base)),
    }


NAMES = [
    "add_participant",
    "edit_participant",
    "add_expense",
    "edit_expense",
    "delete_expense",
    "cancel_payment",
    "add_member",
    "remove_member",
    "register_payment",
    "delete_participant",
    "edit_group",
    "delete_group",
]


@pytest.mark.parametrize("name", NAMES)
def test_every_write_starts_by_locking_the_group(world: World, name: str) -> None:
    table = writes(world)
    assert list(table) == NAMES
    lock, request = table[name]

    queries = group_queries(request)

    assert queries[0].rstrip().endswith(lock), queries[0]
    assert "groups.deleted_at IS NULL" in queries[0]
    # Um bloqueio só no grupo: pedir um mais forte depois causaria impasse.
    assert sum("OF groups" in query for query in queries) == 1


@pytest.mark.parametrize("part", ["participants", "expenses", "balances", "payments", "members"])
def test_reading_locks_nothing(world: World, part: str) -> None:
    queries = group_queries(lambda: world.client.get(f"{world.base}/{part}"))

    assert not any("FOR " in query for query in queries)


def wait_for_blocked(engine: Engine, count: int) -> None:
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


def in_order(engine: Engine, group_id: str, *requests: Callable) -> list:
    """Segura o grupo e solta as requisições, uma de cada vez, na fila do bloqueio.

    Quando a linha é liberada, elas seguem na ordem em que chegaram.
    """
    with ThreadPoolExecutor(max_workers=len(requests)) as pool:
        with engine.connect() as holder:
            transaction = holder.begin()
            holder.execute(
                text("SELECT id FROM groups WHERE id = :id FOR UPDATE"), {"id": group_id}
            )
            futures = []
            try:
                for count, request in enumerate(requests, start=1):
                    futures.append(pool.submit(request))
                    wait_for_blocked(engine, count)
            finally:
                transaction.rollback()
        return [future.result(timeout=30) for future in futures]


def count(engine: Engine, table: str) -> int:
    with engine.connect() as connection:
        return connection.scalar(text(f"SELECT count(*) FROM {table}"))


def test_two_payments_that_together_exceed_the_debt(world: World, clean_database: Engine) -> None:
    register = lambda: world.client.post(f"{world.base}/payments", json=world.payment(600))  # noqa: E731

    first, second = in_order(clean_database, world.group, register, register)

    assert sorted([first.status_code, second.status_code]) == [201, 409]
    assert count(clean_database, "payments") == 1


def test_many_simultaneous_payments_never_exceed_the_debt(world: World) -> None:
    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(
            pool.map(
                lambda _: world.client.post(f"{world.base}/payments", json=world.payment(300)),
                range(16),
            )
        )

    assert sorted(r.status_code for r in responses) == [201] * 3 + [409] * 13
    balances = world.client.get(f"{world.base}/balances").json()["balances"]
    assert balances[1]["balance_cents"] == -100


def test_simultaneous_cancellations_keep_the_first_date(
    world: World, clean_database: Engine
) -> None:
    payment = world.client.post(f"{world.base}/payments", json=world.payment()).json()
    undo = lambda: world.client.post(f"{world.base}/payments/{payment['id']}/cancel")  # noqa: E731

    first, second = in_order(clean_database, world.group, undo, undo)

    assert (first.status_code, second.status_code) == (200, 200)
    assert first.json() == second.json()


@pytest.mark.parametrize("first", ["expense", "removal"])
def test_deleting_a_participant_while_an_expense_cites_them(
    world: World, clean_database: Engine, first: str
) -> None:
    create = lambda: world.client.post(  # noqa: E731
        f"{world.base}/expenses", json=world.expense_body(world.unused)
    )
    delete = lambda: world.client.delete(f"{world.base}/participants/{world.unused}")  # noqa: E731

    if first == "expense":
        created, removed = in_order(clean_database, world.group, create, delete)
        assert created.status_code == 201
        assert_error(removed, 409, "participant_in_use")
    else:
        removed, created = in_order(clean_database, world.group, delete, create)
        assert removed.status_code == 204
        assert_field_errors(created, {"paid_by_id": "not_in_group"})


def test_deleting_a_participant_waits_for_a_payment(world: World, clean_database: Engine) -> None:
    register = lambda: world.client.post(f"{world.base}/payments", json=world.payment())  # noqa: E731
    delete = lambda: world.client.delete(f"{world.base}/participants/{world.b}")  # noqa: E731

    paid, removed = in_order(clean_database, world.group, register, delete)

    assert paid.status_code == 201
    assert_error(removed, 409, "participant_in_use")


@pytest.mark.parametrize(
    "name",
    [name for name in NAMES if name not in ("delete_group", "cancel_payment")],
)
def test_a_write_that_waits_for_the_deletion_answers_404(
    world: World, clean_database: Engine, name: str
) -> None:
    _, request = writes(world)[name]
    delete = lambda: world.client.delete(world.base)  # noqa: E731
    before = [count(clean_database, t) for t in ("participants", "expenses", "payments")]

    deleted, late = in_order(clean_database, world.group, delete, request)

    assert deleted.status_code == 204
    assert_error(late, 404, "group_not_found")
    assert [count(clean_database, t) for t in ("participants", "expenses", "payments")] == before


def test_balance_changes_wait_for_each_other_without_deadlock(
    world: World, clean_database: Engine
) -> None:
    expense = f"{world.base}/expenses/{world.expense['id']}"
    requests = [
        lambda: world.client.post(f"{world.base}/payments", json=world.payment()),
        lambda: world.client.delete(expense + "?version=1"),
        lambda: world.client.post(f"{world.base}/expenses", json=world.expense_body(world.a)),
        lambda: world.client.put(world.base, json={"name": "Novo"}),
        lambda: world.client.delete(f"{world.base}/participants/{world.unused}"),
    ]

    responses = in_order(clean_database, world.group, *requests)

    # Cada um viu o que o anterior fez: o pagamento chegou primeiro e viu a dívida, e a pessoa
    # que estava livre entrou na divisão da despesa nova antes de ser excluída.
    assert [r.status_code for r in responses] == [201, 204, 201, 200, 409]

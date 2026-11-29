"""Pagamentos entre participantes (docs/api.md, "Pagamentos"; ADR 0010)."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.helpers import add_participants, assert_error, assert_field_errors, assert_utc

UNKNOWN_ID = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"
EXCEEDS = "O valor passa do que está em aberto entre essas pessoas."


def add_expense(
    client: TestClient, group_id: str, payer: str, amount: int, split: list[str] | None = None
) -> dict:
    body: dict[str, object] = {"description": "Mercado", "amount_cents": amount}
    body["paid_by_id"] = payer
    if split is not None:
        body["split_between_ids"] = split
    response = client.post(f"/groups/{group_id}/expenses", json=body)
    assert response.status_code == 201
    return response.json()


def payment_body(debtor: str, creditor: str, amount: object) -> dict:
    return {"from_participant_id": debtor, "to_participant_id": creditor, "amount_cents": amount}


def pay(client: TestClient, group_id: str, debtor: str, creditor: str, amount: object):
    body = payment_body(debtor, creditor, amount)
    return client.post(f"/groups/{group_id}/payments", json=body)


def cancel(client: TestClient, group_id: str, payment_id: str):
    return client.post(f"/groups/{group_id}/payments/{payment_id}/cancel")


def listed(client: TestClient, group_id: str) -> list[dict]:
    response = client.get(f"/groups/{group_id}/payments")
    assert response.status_code == 200
    return response.json()["items"]


def balances(client: TestClient, group_id: str) -> dict:
    response = client.get(f"/groups/{group_id}/balances")
    assert response.status_code == 200
    return response.json()


def totals(client: TestClient, group_id: str) -> list[int]:
    return [item["balance_cents"] for item in balances(client, group_id)["balances"]]


def transfers(client: TestClient, group_id: str) -> list[tuple[str, str, int]]:
    return [
        (item["from_participant_id"], item["to_participant_id"], item["amount_cents"])
        for item in balances(client, group_id)["transfers"]
    ]


@pytest.fixture
def people(client: TestClient, group_id: str) -> list[str]:
    return add_participants(client, group_id, "A", "B", "C")


@pytest.fixture
def debts(client: TestClient, group_id: str, people: list[str]) -> list[str]:
    """A pagou 3000 divididos por três: A +2000, B -1000, C -1000."""
    add_expense(client, group_id, people[0], 3000)
    return people


@pytest.fixture
def contract_example(client: TestClient, group_id: str, people: list[str]) -> list[str]:
    """Os saldos dos exemplos do contrato: A -584, B 917 e C -333."""
    a, b, _ = people
    add_expense(client, group_id, a, 1000)
    add_expense(client, group_id, b, 2500, [a, b])
    assert totals(client, group_id) == [-584, 917, -333]
    return people


# Registrar


def test_registers_a_payment(client: TestClient, group_id: str, debts: list[str]) -> None:
    a, b, _ = debts

    response = pay(client, group_id, b, a, 1000)

    assert response.status_code == 201
    payment = response.json()
    assert set(payment) == {
        "id",
        "group_id",
        "from_participant_id",
        "to_participant_id",
        "amount_cents",
        "created_at",
        "canceled_at",
    }
    assert uuid.UUID(payment["id"]).version == 4
    assert payment["group_id"] == group_id
    assert (payment["from_participant_id"], payment["to_participant_id"]) == (b, a)
    assert payment["amount_cents"] == 1000
    assert payment["canceled_at"] is None
    assert_utc(payment["created_at"])
    assert listed(client, group_id) == [payment]


def test_payment_changes_balances_and_transfers(
    client: TestClient, group_id: str, debts: list[str]
) -> None:
    a, b, c = debts

    pay(client, group_id, b, a, 1000)

    assert balances(client, group_id) == {
        "balances": [
            {
                "participant_id": a,
                "paid_cents": 3000,
                "share_cents": 1000,
                "sent_cents": 0,
                "received_cents": 1000,
                "balance_cents": 1000,
            },
            {
                "participant_id": b,
                "paid_cents": 0,
                "share_cents": 1000,
                "sent_cents": 1000,
                "received_cents": 0,
                "balance_cents": 0,
            },
            {
                "participant_id": c,
                "paid_cents": 0,
                "share_cents": 1000,
                "sent_cents": 0,
                "received_cents": 0,
                "balance_cents": -1000,
            },
        ],
        "transfers": [{"from_participant_id": c, "to_participant_id": a, "amount_cents": 1000}],
    }


@pytest.mark.parametrize(
    ("debtor", "creditor", "amount", "expected"),
    [
        # A tabela do contrato: A=0, B=1, C=2.
        (0, 1, 584, [0, 333, -333]),
        (0, 1, 300, [-284, 617, -333]),
        (2, 1, 333, [-584, 584, 0]),  # fora da transferência sugerida
        (0, 1, 1, [-583, 916, -333]),
    ],
)
def test_accepts_up_to_what_is_open(
    client: TestClient,
    group_id: str,
    contract_example: list[str],
    debtor: int,
    creditor: int,
    amount: int,
    expected: list[int],
) -> None:
    ids = contract_example

    response = pay(client, group_id, ids[debtor], ids[creditor], amount)

    assert response.status_code == 201
    assert totals(client, group_id) == expected


@pytest.mark.parametrize(
    ("debtor", "creditor", "amount"),
    [
        (0, 1, 585),  # A deve só 584
        (2, 1, 334),  # C deve só 333
        (1, 0, 1),  # B não deve nada
        (0, 2, 100),  # C não tem a receber
        (0, 1, 100_000_000),
    ],
)
def test_refuses_more_than_what_is_open(
    client: TestClient,
    group_id: str,
    contract_example: list[str],
    debtor: int,
    creditor: int,
    amount: int,
) -> None:
    ids = contract_example

    response = pay(client, group_id, ids[debtor], ids[creditor], amount)

    assert_error(response, 409, "payment_exceeds_balance")
    assert response.json()["error"]["message"] == EXCEEDS
    assert listed(client, group_id) == []
    assert totals(client, group_id) == [-584, 917, -333]


def test_limits_by_what_the_receiver_has_to_get(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    a, b, c = people
    add_expense(client, group_id, a, 100, [c])
    add_expense(client, group_id, b, 900, [c])

    above = pay(client, group_id, c, a, 101)  # C deve 1000, mas A só tem 100 a receber
    exact = pay(client, group_id, c, a, 100)

    assert_error(above, 409, "payment_exceeds_balance")
    assert exact.status_code == 201


def test_partial_payments_until_settled(
    client: TestClient, group_id: str, debts: list[str]
) -> None:
    a, b, _ = debts

    for amount in (400, 400, 200):
        assert pay(client, group_id, b, a, amount).status_code == 201

    assert totals(client, group_id) == [1000, 0, -1000]
    assert_error(pay(client, group_id, b, a, 1), 409, "payment_exceeds_balance")
    assert len(listed(client, group_id)) == 3


def test_large_debts_are_paid_in_parts(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    a, b, _ = people
    for _ in range(3):
        add_expense(client, group_id, a, 100_000_000, [b])

    for _ in range(3):
        assert pay(client, group_id, b, a, 100_000_000).status_code == 201

    result = balances(client, group_id)
    assert [item["balance_cents"] for item in result["balances"]] == [0, 0, 0]
    assert result["balances"][1]["sent_cents"] == 300_000_000


@pytest.mark.parametrize(
    ("field", "value", "code"),
    [
        ("from_participant_id", None, "required"),
        ("from_participant_id", "  ", "required"),
        ("from_participant_id", 1, "invalid_type"),
        ("from_participant_id", "ana", "invalid_format"),
        ("from_participant_id", UNKNOWN_ID, "not_in_group"),
        ("to_participant_id", None, "required"),
        ("to_participant_id", "", "required"),
        ("to_participant_id", ["x"], "invalid_type"),
        ("to_participant_id", "ana", "invalid_format"),
        ("to_participant_id", UNKNOWN_ID, "not_in_group"),
        ("amount_cents", None, "required"),
        ("amount_cents", 0, "out_of_range"),
        ("amount_cents", -1, "out_of_range"),
        ("amount_cents", 100_000_001, "out_of_range"),
        ("amount_cents", 1.0, "invalid_type"),
        ("amount_cents", "1", "invalid_type"),
        ("amount_cents", True, "invalid_type"),
    ],
)
def test_rejects_invalid_field(
    client: TestClient, group_id: str, debts: list[str], field: str, value: object, code: str
) -> None:
    body = {**payment_body(debts[1], debts[0], 100), field: value}

    response = client.post(f"/groups/{group_id}/payments", json=body)

    assert_field_errors(response, {field: code})
    assert listed(client, group_id) == []


def test_explains_missing_and_unknown_fields(client: TestClient, group_id: str) -> None:
    empty = client.post(f"/groups/{group_id}/payments", json={})
    extra = client.post(
        f"/groups/{group_id}/payments",
        json={**payment_body(UNKNOWN_ID, str(uuid.uuid4()), 1), "canceled_at": None},
    )

    assert_field_errors(
        empty,
        {
            "from_participant_id": "required",
            "to_participant_id": "required",
            "amount_cents": "required",
        },
    )
    assert [item["message"] for item in empty.json()["error"]["fields"]] == [
        "Informe quem pagou.",
        "Informe quem recebeu.",
        "Informe o valor.",
    ]
    assert_field_errors(extra, {"canceled_at": "unknown_field"})


@pytest.mark.parametrize("sent", [str.lower, str.upper])
def test_refuses_the_same_participant(
    client: TestClient, group_id: str, debts: list[str], sent
) -> None:
    response = pay(client, group_id, debts[0], sent(debts[0]), 100)

    assert_field_errors(response, {"to_participant_id": "same_participant"})


def test_same_participant_is_a_format_error(client: TestClient) -> None:
    # Vem antes do 404 do grupo e do `not_in_group`.
    response = pay(client, UNKNOWN_ID, UNKNOWN_ID, UNKNOWN_ID, 1)

    assert_field_errors(response, {"to_participant_id": "same_participant"})


def test_refuses_participants_of_another_group(
    client: TestClient, group_id: str, debts: list[str]
) -> None:
    other = client.post("/groups", json={"name": "Outro"}).json()["id"]
    x, y = add_participants(client, other, "X", "Y")

    both = pay(client, group_id, x, y, 1)

    assert_field_errors(
        both, {"from_participant_id": "not_in_group", "to_participant_id": "not_in_group"}
    )
    assert [item["message"] for item in both.json()["error"]["fields"]] == [
        "Quem pagou precisa ser participante do grupo.",
        "Quem recebeu precisa ser participante do grupo.",
    ]
    assert listed(client, group_id) == []
    assert listed(client, other) == []


@pytest.mark.parametrize("method", ["GET", "POST"])
def test_unknown_group(client: TestClient, method: str) -> None:
    body = payment_body(UNKNOWN_ID, str(uuid.uuid4()), 1) if method == "POST" else None

    response = client.request(method, f"/groups/{UNKNOWN_ID}/payments", json=body)

    assert_error(response, 404, "group_not_found")


# Desfazer


def test_cancel_restores_the_balances(client: TestClient, group_id: str, debts: list[str]) -> None:
    a, b, _ = debts
    before = balances(client, group_id)
    payment = pay(client, group_id, b, a, 1000).json()

    response = cancel(client, group_id, payment["id"])

    assert response.status_code == 200
    canceled = response.json()
    assert canceled == {**payment, "canceled_at": canceled["canceled_at"]}
    assert_utc(canceled["canceled_at"])
    assert balances(client, group_id) == before
    assert listed(client, group_id) == [canceled]  # continua na lista


def test_cancel_twice_changes_nothing(
    client: TestClient, clean_database: Engine, group_id: str, debts: list[str]
) -> None:
    payment = pay(client, group_id, debts[1], debts[0], 1000).json()
    first = cancel(client, group_id, payment["id"])

    def row_version() -> list:
        with clean_database.connect() as connection:
            return connection.execute(text("SELECT xmin::text, * FROM payments")).all()

    stored = row_version()
    second = cancel(client, group_id, payment["id"].upper())

    assert (first.status_code, second.status_code) == (200, 200)
    assert second.json() == first.json()
    assert row_version() == stored


def test_a_canceled_debt_can_be_paid_again(
    client: TestClient, group_id: str, debts: list[str]
) -> None:
    a, b, _ = debts
    payment = pay(client, group_id, b, a, 1000).json()
    cancel(client, group_id, payment["id"])

    again = pay(client, group_id, b, a, 1000)

    assert again.status_code == 201
    assert again.json()["id"] != payment["id"]


@pytest.mark.parametrize("target", ["unknown", "from_another_group"])
def test_payment_not_found(
    client: TestClient, group_id: str, debts: list[str], target: str
) -> None:
    other = client.post("/groups", json={"name": "Outro"}).json()["id"]
    x, y = add_participants(client, other, "X", "Y")
    add_expense(client, other, x, 10, [y])
    elsewhere = pay(client, other, y, x, 10).json()
    wanted = UNKNOWN_ID if target == "unknown" else elsewhere["id"]

    response = cancel(client, group_id, wanted)

    assert_error(response, 404, "payment_not_found")
    assert response.json()["error"]["message"] == "Pagamento não encontrado."
    assert listed(client, other) == [elsewhere]


def test_payment_id_must_be_uuid(client: TestClient, group_id: str) -> None:
    response = cancel(client, group_id, "abc")

    assert_field_errors(response, {"payment_id": "invalid_format"})
    assert response.json()["error"]["fields"][0]["message"] == (
        "O identificador do pagamento precisa ser um UUID."
    )


@pytest.mark.parametrize(
    ("method", "suffix"),
    [("PUT", ""), ("DELETE", ""), ("PUT", "/{id}/cancel"), ("DELETE", "/{id}/cancel")],
)
def test_payments_cannot_be_edited_or_deleted(
    client: TestClient, group_id: str, method: str, suffix: str
) -> None:
    address = f"/groups/{group_id}/payments" + suffix.format(id=UNKNOWN_ID)

    assert_error(client.request(method, address), 405, "method_not_allowed")


# Lista


def test_lists_no_payments(client: TestClient, group_id: str) -> None:
    assert listed(client, group_id) == []


def test_lists_from_newest_to_oldest_with_canceled_ones(
    client: TestClient, group_id: str, debts: list[str]
) -> None:
    a, b, c = debts
    first = pay(client, group_id, b, a, 1).json()
    second = pay(client, group_id, c, a, 2).json()
    third = pay(client, group_id, b, a, 3).json()
    undone = cancel(client, group_id, second["id"]).json()

    assert listed(client, group_id) == [third, undone, first]


def test_breaks_list_ties_by_id(
    client: TestClient, clean_database: Engine, group_id: str, people: list[str]
) -> None:
    ids = [uuid.UUID(int=number) for number in (3, 1, 2)]
    with clean_database.begin() as connection:
        for payment_id in ids:
            connection.execute(
                text(
                    "INSERT INTO payments (id, group_id, from_participant_id, "
                    "to_participant_id, amount_cents, created_at) "
                    "VALUES (:id, :group, :a, :b, 1, '2026-12-01T15:00:00Z')"
                ),
                {"id": payment_id, "group": group_id, "a": people[0], "b": people[1]},
            )

    assert [item["id"] for item in listed(client, group_id)] == [str(i) for i in sorted(ids)]


# Despesas depois do pagamento


def test_changing_expenses_keeps_the_payments(
    client: TestClient, group_id: str, people: list[str]
) -> None:
    a, b, c = people
    expense = add_expense(client, group_id, a, 3000)
    payment = pay(client, group_id, b, a, 1000).json()

    deleted = client.delete(f"/groups/{group_id}/expenses/{expense['id']}?version=1")

    assert deleted.status_code == 204
    assert listed(client, group_id) == [payment]
    assert totals(client, group_id) == [-1000, 1000, 0]  # quem pagou passa a ter a receber
    assert transfers(client, group_id) == [(a, b, 1000)]


def test_balances_always_add_up_to_zero(client: TestClient, group_id: str) -> None:
    ids = add_participants(client, group_id, *"ABCDEF")
    add_expense(client, group_id, ids[0], 10_001)
    add_expense(client, group_id, ids[3], 777, ids[1:5])

    done = []
    # Quita seguindo as sugestões, em partes, até ninguém dever.
    while suggested := transfers(client, group_id):
        debtor, creditor, amount = suggested[0]
        response = pay(client, group_id, debtor, creditor, (amount + 1) // 2)
        assert response.status_code == 201
        done.append(response.json()["id"])
        result = balances(client, group_id)["balances"]
        assert sum(item["balance_cents"] for item in result) == 0
        for item in result:
            assert item["balance_cents"] == (
                item["paid_cents"]
                - item["share_cents"]
                + item["sent_cents"]
                - item["received_cents"]
            )
    assert totals(client, group_id) == [0] * 6
    for payment_id in done:
        cancel(client, group_id, payment_id)
    assert sum(abs(value) for value in totals(client, group_id)) > 0
    assert all(item["sent_cents"] == 0 for item in balances(client, group_id)["balances"])

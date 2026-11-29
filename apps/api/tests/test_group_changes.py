"""Renomear e excluir grupos e participantes (ADR 0011)."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.helpers import add_participants, assert_error, assert_field_errors

UNKNOWN_ID = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"
IN_USE = "Este participante está em despesas ou pagamentos e não pode ser excluído."


def group(client: TestClient, group_id: str) -> dict:
    (found,) = [g for g in client.get("/groups").json()["items"] if g["id"] == group_id]
    return found


def participants(client: TestClient, group_id: str) -> list[dict]:
    return client.get(f"/groups/{group_id}/participants").json()["items"]


def rename(client: TestClient, group_id: str, participant_id: str, name: object):
    return client.put(f"/groups/{group_id}/participants/{participant_id}", json={"name": name})


def remove(client: TestClient, group_id: str, participant_id: str):
    return client.delete(f"/groups/{group_id}/participants/{participant_id}")


def expense(
    client: TestClient, group_id: str, payer: str, split: list[str], amount: int = 100
) -> dict:
    body = {"description": "Mercado", "amount_cents": amount, "paid_by_id": payer}
    response = client.post(
        f"/groups/{group_id}/expenses", json={**body, "split_between_ids": split}
    )
    assert response.status_code == 201
    return response.json()


def payment(client: TestClient, group_id: str, debtor: str, creditor: str) -> str:
    body = {"from_participant_id": debtor, "to_participant_id": creditor, "amount_cents": 1}
    response = client.post(f"/groups/{group_id}/payments", json=body)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def row_counts(engine: Engine) -> list[int]:
    tables = ("groups", "participants", "expenses", "expense_shares", "payments", "group_members")
    with engine.connect() as connection:
        return [connection.scalar(text(f"SELECT count(*) FROM {table}")) for table in tables]


# Renomear o grupo


def test_renames_the_group(client: TestClient, group_id: str) -> None:
    before = group(client, group_id)

    response = client.put(f"/groups/{group_id}", json={"name": "  Viagem \t de   julho "})

    assert response.status_code == 200
    assert response.json() == {**before, "name": "Viagem de julho"}
    assert group(client, group_id) == response.json()


def test_the_last_change_wins(client: TestClient, group_id: str) -> None:
    client.put(f"/groups/{group_id}", json={"name": "Primeiro"})

    client.put(f"/groups/{group_id}", json={"name": "Segundo"})

    assert group(client, group_id)["name"] == "Segundo"


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({}, {"name": "required"}),
        ({"name": "  "}, {"name": "required"}),
        ({"name": 1}, {"name": "invalid_type"}),
        ({"name": "a" * 81}, {"name": "too_long"}),
        ({"name": "Grupo\u200b"}, {"name": "invalid_characters"}),
        ({"name": "Novo", "role": "owner"}, {"role": "unknown_field"}),
    ],
)
def test_rejects_invalid_group_name(
    client: TestClient, group_id: str, body: dict, expected: dict[str, str]
) -> None:
    before = group(client, group_id)

    response = client.put(f"/groups/{group_id}", json=body)

    assert_field_errors(response, expected)
    assert group(client, group_id) == before


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
def test_unknown_or_invalid_group(client: TestClient, method: str) -> None:
    body = {"name": "Novo"} if method == "PUT" else None

    missing = client.request(method, f"/groups/{UNKNOWN_ID}", json=body)
    invalid = client.request(method, "/groups/abc", json=body)

    assert_error(missing, 404, "group_not_found")
    assert_field_errors(invalid, {"group_id": "invalid_format"})


@pytest.mark.parametrize("method", ["GET", "PATCH", "POST"])
def test_there_is_no_route_for_a_single_group(
    client: TestClient, group_id: str, method: str
) -> None:
    assert_error(client.request(method, f"/groups/{group_id}"), 405, "method_not_allowed")


# Excluir o grupo


def test_deleting_a_group_hides_it_and_keeps_the_data(
    client: TestClient, sign_up, clean_database: Engine, group_id: str
) -> None:
    member = sign_up("bia@exemplo.com")
    client.post(f"/groups/{group_id}/members", json={"email": "bia@exemplo.com"})
    a, b = add_participants(client, group_id, "A", "B")
    expense(client, group_id, a, [b])
    payment(client, group_id, b, a)  # dívida em aberto não impede a exclusão
    other = client.post("/groups", json={"name": "Fica"}).json()
    before = row_counts(clean_database)

    response = client.delete(f"/groups/{group_id}")

    assert response.status_code == 204
    assert response.content == b""
    assert client.get("/groups").json() == {"items": [other]}
    assert member.get("/groups").json() == {"items": []}
    for browser in (client, member):
        assert_error(browser.get(f"/groups/{group_id}/balances"), 404, "group_not_found")
    assert row_counts(clean_database) == before
    with clean_database.connect() as connection:
        deleted = connection.execute(
            text("SELECT id::text FROM groups WHERE deleted_at IS NOT NULL")
        ).scalars()
        assert deleted.all() == [group_id]


def test_deleting_again_answers_404(
    client: TestClient, clean_database: Engine, group_id: str
) -> None:
    client.delete(f"/groups/{group_id}")
    with clean_database.connect() as connection:
        first = connection.scalar(text("SELECT deleted_at FROM groups"))

    again = client.delete(f"/groups/{group_id}")
    renamed = client.put(f"/groups/{group_id}", json={"name": "Volta"})

    assert_error(again, 404, "group_not_found")
    assert_error(renamed, 404, "group_not_found")
    with clean_database.connect() as connection:
        assert connection.scalar(text("SELECT deleted_at FROM groups")) == first


# Renomear participante


def test_renames_a_participant(client: TestClient, group_id: str) -> None:
    a, b = add_participants(client, group_id, "Ana", "Bia")
    saved = expense(client, group_id, a, [b, a])
    before = participants(client, group_id)

    response = rename(client, group_id, a, "  Ana   Paula ")

    assert response.status_code == 200
    assert response.json() == {**before[0], "name": "Ana Paula"}
    assert participants(client, group_id) == [response.json(), before[1]]  # mesma ordem
    assert client.get(f"/groups/{group_id}/expenses").json() == {"items": [saved]}


@pytest.mark.parametrize("name", ["ANA", "ana", "Ana"])
def test_may_change_only_the_case_of_the_own_name(
    client: TestClient, group_id: str, name: str
) -> None:
    (a,) = add_participants(client, group_id, "Ana")

    response = rename(client, group_id, a, name)

    assert response.status_code == 200
    assert response.json()["name"] == name


@pytest.mark.parametrize("name", ["Bia", "BIA", "  bia "])
def test_refuses_a_name_taken_by_someone_else(client: TestClient, group_id: str, name: str) -> None:
    a, _ = add_participants(client, group_id, "Ana", "Bia")
    before = participants(client, group_id)

    response = rename(client, group_id, a, name)

    assert_error(response, 409, "participant_name_taken")
    assert participants(client, group_id) == before


@pytest.mark.parametrize(
    ("name", "code"),
    [
        (None, "required"),
        ("", "required"),
        (1, "invalid_type"),
        ("a" * 51, "too_long"),
        ("a" * 1001, "too_long"),
        ("Ana\x00", "invalid_characters"),
    ],
)
def test_rejects_invalid_participant_name(
    client: TestClient, group_id: str, name: object, code: str
) -> None:
    (a,) = add_participants(client, group_id, "Ana")

    response = rename(client, group_id, a, name)

    assert_field_errors(response, {"name": code})
    assert participants(client, group_id)[0]["name"] == "Ana"


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
@pytest.mark.parametrize("target", ["unknown", "from_another_group"])
def test_participant_not_found(client: TestClient, group_id: str, method: str, target: str) -> None:
    other = client.post("/groups", json={"name": "Outro"}).json()["id"]
    (elsewhere,) = add_participants(client, other, "Ana")
    wanted = UNKNOWN_ID if target == "unknown" else elsewhere

    response = client.request(
        method,
        f"/groups/{group_id}/participants/{wanted}",
        json={"name": "Novo"} if method == "PUT" else None,
    )

    assert_error(response, 404, "participant_not_found")
    assert response.json()["error"]["message"] == "Participante não encontrado."
    assert [p["name"] for p in participants(client, other)] == ["Ana"]


@pytest.mark.parametrize("method", ["PUT", "DELETE"])
def test_participant_id_must_be_uuid(client: TestClient, group_id: str, method: str) -> None:
    response = client.request(
        method,
        f"/groups/{group_id}/participants/abc",
        json={"name": "Novo"} if method == "PUT" else None,
    )

    assert_field_errors(response, {"participant_id": "invalid_format"})
    assert response.json()["error"]["fields"][0]["message"] == (
        "O identificador do participante precisa ser um UUID."
    )


def test_role_is_checked_before_the_participant(client: TestClient, sign_up, group_id: str) -> None:
    member = sign_up("bia@exemplo.com")
    client.post(f"/groups/{group_id}/members", json={"email": "bia@exemplo.com"})

    assert_error(rename(member, group_id, UNKNOWN_ID, "X"), 403, "owner_required")
    assert_error(remove(member, group_id, UNKNOWN_ID), 403, "owner_required")


# Excluir participante


def test_deletes_an_unused_participant(client: TestClient, group_id: str) -> None:
    a, b = add_participants(client, group_id, "Ana", "Bia")

    response = remove(client, group_id, a)

    assert response.status_code == 204
    assert response.content == b""
    assert [p["id"] for p in participants(client, group_id)] == [b]
    assert_error(remove(client, group_id, a), 404, "participant_not_found")
    # O nome fica livre para outra pessoa.
    assert client.post(f"/groups/{group_id}/participants", json={"name": "Ana"}).status_code == 201


@pytest.mark.parametrize(
    "use",
    ["paid", "share", "share_of_zero", "sent", "received", "canceled_sent", "canceled_received"],
)
def test_refuses_to_delete_a_participant_in_use(
    client: TestClient, clean_database: Engine, group_id: str, use: str
) -> None:
    a, b, c = add_participants(client, group_id, "A", "B", "C")
    if use == "paid":
        expense(client, group_id, c, [a])
    elif use == "share":
        expense(client, group_id, a, [c])
    elif use == "share_of_zero":
        saved = expense(client, group_id, a, [a, b, c], amount=1)
        assert saved["shares"][2] == {"participant_id": c, "share_cents": 0}
    else:
        debtor, creditor = (c, a) if "sent" in use else (a, c)
        saved = expense(client, group_id, creditor, [debtor])
        payment_id = payment(client, group_id, debtor, creditor)
        # Sem a despesa, só o pagamento cita a pessoa.
        client.delete(f"/groups/{group_id}/expenses/{saved['id']}?version=1")
        if use.startswith("canceled"):
            client.post(f"/groups/{group_id}/payments/{payment_id}/cancel")
    before = row_counts(clean_database)

    response = remove(client, group_id, c)

    assert_error(response, 409, "participant_in_use")
    assert response.json()["error"]["message"] == IN_USE
    assert row_counts(clean_database) == before


@pytest.mark.parametrize("change", ["expense_deleted", "taken_out_of_the_expense"])
def test_deletes_who_is_no_longer_in_any_expense(
    client: TestClient, group_id: str, change: str
) -> None:
    a, b, c = add_participants(client, group_id, "A", "B", "C")
    saved = expense(client, group_id, c, [a, c])
    address = f"/groups/{group_id}/expenses/{saved['id']}"
    if change == "expense_deleted":
        client.delete(address + "?version=1")
    else:
        body = {"description": "Mercado", "amount_cents": 100, "paid_by_id": a, "version": 1}
        assert client.put(address, json={**body, "split_between_ids": [a, b]}).status_code == 200

    assert remove(client, group_id, c).status_code == 204


def test_balances_ignore_a_deleted_participant(client: TestClient, group_id: str) -> None:
    a, b = add_participants(client, group_id, "A", "B")
    remove(client, group_id, b)

    result = client.get(f"/groups/{group_id}/balances").json()

    assert [item["participant_id"] for item in result["balances"]] == [a]


def test_deleted_participant_cannot_be_used(client: TestClient, group_id: str) -> None:
    a, b = add_participants(client, group_id, "A", "B")
    remove(client, group_id, b)
    body = {"description": "x", "amount_cents": 1, "paid_by_id": b}

    response = client.post(f"/groups/{group_id}/expenses", json=body)

    assert_field_errors(response, {"paid_by_id": "not_in_group"})
    assert uuid.UUID(a)

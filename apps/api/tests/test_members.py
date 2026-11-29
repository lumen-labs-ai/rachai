"""Membros do grupo (docs/api.md, rotas `/groups/{group_id}/members`)."""

import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from app.services import groups as groups_service
from tests.helpers import add_participants, assert_error, assert_field_errors, assert_utc

UNKNOWN_ID = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"
BIA = "bia@exemplo.com"


def user_id(client: TestClient) -> str:
    return client.get("/auth/me").json()["id"]


def add(client: TestClient, group_id: str, email: str = BIA):
    return client.post(f"/groups/{group_id}/members", json={"email": email})


def remove(client: TestClient, group_id: str, target: str):
    return client.delete(f"/groups/{group_id}/members/{target}")


def members(client: TestClient, group_id: str) -> list[dict]:
    response = client.get(f"/groups/{group_id}/members")
    assert response.status_code == 200
    return response.json()["items"]


@pytest.fixture
def bia(sign_up) -> TestClient:
    return sign_up(BIA)


def test_creator_is_the_owner(client: TestClient, group_id: str) -> None:
    (owner,) = members(client, group_id)

    assert set(owner) == {"user_id", "email", "role", "created_at"}
    assert owner["user_id"] == user_id(client)
    assert (owner["email"], owner["role"]) == ("ana@exemplo.com", "owner")
    assert_utc(owner["created_at"])


def test_creating_a_group_is_all_or_nothing(
    client: TestClient, clean_database: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(groups_service, "OWNER", "dono")  # o banco recusa este papel

    response = client.post("/groups", json={"name": "Falha"})

    assert_error(response, 500, "internal_error")
    with clean_database.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM groups")) == 0


def test_adds_a_member(client: TestClient, group_id: str, bia: TestClient) -> None:
    response = add(client, group_id, "  BIA@Exemplo.com ")

    assert response.status_code == 201
    body = response.json()
    assert set(body) == {"user_id", "email", "role", "created_at"}
    assert (body["user_id"], body["email"], body["role"]) == (user_id(bia), BIA, "member")
    assert_utc(body["created_at"])
    assert members(client, group_id)[1] == body
    assert members(bia, group_id) == members(client, group_id)
    assert bia.get("/groups").json()["items"][0]["role"] == "member"


def test_adding_a_member_creates_no_participant(
    client: TestClient, group_id: str, bia: TestClient
) -> None:
    add(client, group_id)

    assert client.get(f"/groups/{group_id}/participants").json() == {"items": []}


def test_lists_the_owner_first_and_then_by_entry(
    client: TestClient, sign_up, clean_database: Engine, group_id: str
) -> None:
    emails = ["duda@exemplo.com", "caio@exemplo.com", BIA]
    for email in emails:
        sign_up(email)
        assert add(client, group_id, email).status_code == 201
    # Quem entrou como membro antes do dono, por data, continua depois dele.
    later = "UPDATE group_members SET created_at = now() + interval '1 day' WHERE role = 'owner'"
    with clean_database.begin() as connection:
        connection.execute(text(later))

    assert [m["email"] for m in members(client, group_id)] == ["ana@exemplo.com", *emails]


def test_breaks_entry_ties_by_user_id(
    client: TestClient, sign_up, clean_database: Engine, group_id: str
) -> None:
    ids = []
    for email in (BIA, "caio@exemplo.com", "duda@exemplo.com"):
        sign_up(email)
        ids.append(add(client, group_id, email).json()["user_id"])
    with clean_database.begin() as connection:
        connection.execute(
            text("UPDATE group_members SET created_at = '2026-12-01' WHERE role = 'member'")
        )

    assert [m["user_id"] for m in members(client, group_id)][1:] == sorted(ids, key=uuid.UUID)


def test_unknown_email(client: TestClient, group_id: str) -> None:
    response = add(client, group_id, "ninguem@exemplo.com")

    assert_error(response, 404, "user_not_found")
    assert response.json()["error"]["message"] == "Não encontramos conta com esse e-mail."


@pytest.mark.parametrize("email", [BIA, " BIA@EXEMPLO.COM ", "ana@exemplo.com"])
def test_already_member(client: TestClient, group_id: str, bia: TestClient, email: str) -> None:
    add(client, group_id)
    before = members(client, group_id)

    response = add(client, group_id, email)

    assert_error(response, 409, "already_member")
    assert members(client, group_id) == before


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({}, {"email": "required"}),
        ({"email": None}, {"email": "required"}),
        ({"email": " "}, {"email": "required"}),
        ({"email": 1}, {"email": "invalid_type"}),
        ({"email": "bia"}, {"email": "invalid_format"}),
        ({"email": "bia@exemplo"}, {"email": "invalid_format"}),
        ({"email": "a" * 250 + "@exemplo.com"}, {"email": "too_long"}),
        ({"email": BIA, "role": "owner"}, {"role": "unknown_field"}),
    ],
)
def test_rejects_invalid_body(
    client: TestClient, group_id: str, bia: TestClient, body: dict, expected: dict[str, str]
) -> None:
    response = client.post(f"/groups/{group_id}/members", json=body)

    assert_field_errors(response, expected)
    assert len(members(client, group_id)) == 1


def test_owner_removes_a_member_and_keeps_the_data(
    client: TestClient, group_id: str, bia: TestClient
) -> None:
    add(client, group_id)
    (person,) = add_participants(bia, group_id, "Bia")
    body = {"description": "Mercado", "amount_cents": 100, "paid_by_id": person}
    expense = bia.post(f"/groups/{group_id}/expenses", json=body).json()

    response = remove(client, group_id, user_id(bia))

    assert response.status_code == 204
    assert response.content == b""
    assert len(members(client, group_id)) == 1
    assert client.get(f"/groups/{group_id}/expenses").json() == {"items": [expense]}
    assert len(client.get(f"/groups/{group_id}/participants").json()["items"]) == 1
    assert bia.get("/auth/me").status_code == 200  # a conta continua


def test_member_leaves_and_may_come_back(
    client: TestClient, group_id: str, bia: TestClient
) -> None:
    add(client, group_id)
    identifier = user_id(bia)

    assert remove(bia, group_id, identifier.upper()).status_code == 204

    assert_error(remove(bia, group_id, identifier), 404, "group_not_found")
    assert add(client, group_id).status_code == 201
    assert bia.get(f"/groups/{group_id}/members").status_code == 200


def test_owner_cannot_leave(client: TestClient, group_id: str) -> None:
    response = remove(client, group_id, user_id(client))

    assert_error(response, 409, "owner_cannot_leave")
    assert response.json()["error"]["message"] == (
        "O dono não pode sair do grupo nem ser removido."
    )
    assert len(members(client, group_id)) == 1


@pytest.mark.parametrize("target", ["unknown", "account_outside", "removed"])
def test_member_not_found(client: TestClient, group_id: str, bia: TestClient, target: str) -> None:
    identifier = UNKNOWN_ID if target == "unknown" else user_id(bia)
    if target == "removed":
        add(client, group_id)
        remove(client, group_id, identifier)

    response = remove(client, group_id, identifier)

    assert_error(response, 404, "member_not_found")
    assert response.json()["error"]["message"] == "Essa pessoa não é membro do grupo."


@pytest.mark.parametrize("target", ["unknown", "owner", "another_member"])
def test_member_cannot_remove_anyone_else(
    client: TestClient, sign_up, group_id: str, bia: TestClient, target: str
) -> None:
    caio = sign_up("caio@exemplo.com")
    add(client, group_id)
    add(client, group_id, "caio@exemplo.com")
    identifier = {
        "unknown": UNKNOWN_ID,
        "owner": user_id(client),
        "another_member": user_id(caio),
    }[target]

    response = remove(bia, group_id, identifier)

    assert_error(response, 403, "owner_required")
    assert len(members(client, group_id)) == 3


def test_invalid_user_id(client: TestClient, group_id: str) -> None:
    response = remove(client, group_id, "abc")

    assert_field_errors(response, {"user_id": "invalid_format"})
    assert response.json()["error"]["fields"][0]["message"] == (
        "O identificador da conta precisa ser um UUID."
    )


def test_role_in_one_group_does_not_reach_another(
    client: TestClient, group_id: str, bia: TestClient
) -> None:
    add(client, group_id)
    own = bia.post("/groups", json={"name": "Da Bia"}).json()["id"]

    assert add(bia, own, "ana@exemplo.com").status_code == 201  # dona do próprio grupo
    assert_error(add(bia, group_id, "ana@exemplo.com"), 403, "owner_required")
    assert_error(remove(client, own, user_id(bia)), 403, "owner_required")


def test_simultaneous_additions_create_one_membership(
    client: TestClient, group_id: str, bia: TestClient
) -> None:
    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(pool.map(lambda _: add(client, group_id), range(8)))

    assert sorted(response.status_code for response in responses) == [201] + [409] * 7
    assert len(members(client, group_id)) == 2


def test_simultaneous_removals(client: TestClient, group_id: str, bia: TestClient) -> None:
    add(client, group_id)
    identifier = user_id(bia)

    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(pool.map(lambda _: remove(client, group_id, identifier), range(8)))

    assert sorted(response.status_code for response in responses) == [204] + [404] * 7

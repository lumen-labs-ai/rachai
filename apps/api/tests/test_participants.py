import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from tests.helpers import assert_error, assert_field_errors, assert_utc

UNKNOWN_GROUP = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"


def add(client: TestClient, group_id: str, name: object):
    return client.post(f"/groups/{group_id}/participants", json={"name": name})


def names(client: TestClient, group_id: str) -> list[str]:
    response = client.get(f"/groups/{group_id}/participants")
    assert response.status_code == 200
    return [item["name"] for item in response.json()["items"]]


def test_adds_participant(client: TestClient, group_id: str) -> None:
    response = add(client, group_id, "  Ana   Maria ")

    assert response.status_code == 201
    body = response.json()
    assert set(body) == {"id", "group_id", "name", "created_at"}
    assert uuid.UUID(body["id"]).version == 4
    assert body["group_id"] == group_id
    assert body["name"] == "Ana Maria"
    assert_utc(body["created_at"])


def test_lists_no_participants(client: TestClient, group_id: str) -> None:
    response = client.get(f"/groups/{group_id}/participants")

    assert response.status_code == 200
    assert response.json() == {"items": []}


def test_lists_participants_in_the_order_they_were_added(client: TestClient, group_id: str) -> None:
    created = [add(client, group_id, name).json() for name in ("Carla", "Ana", "Bia")]

    response = client.get(f"/groups/{group_id}/participants")

    assert response.status_code == 200
    assert response.json() == {"items": created}


def test_breaks_ties_by_id(client: TestClient, clean_database: Engine, group_id: str) -> None:
    ids = [uuid.UUID(int=number) for number in (3, 1, 2)]
    with clean_database.begin() as connection:
        for participant_id in ids:
            connection.execute(
                text(
                    "INSERT INTO participants (id, group_id, name, created_at) "
                    "VALUES (:id, :group_id, :name, '2026-12-01T14:30:00Z')"
                ),
                {"id": participant_id, "group_id": group_id, "name": str(participant_id)},
            )

    items = client.get(f"/groups/{group_id}/participants").json()["items"]

    assert [item["id"] for item in items] == [str(item) for item in sorted(ids)]


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("Ana", "Ana"),
        ("Ana", "ANA"),
        ("João", "joão"),
        ("JOÃO", "João"),
        ("Érica", "érica"),
        ("João", "JOÃO"),  # NFC antes de comparar
        ("Ana Maria", "  ana \t  MARIA "),  # espaços antes de comparar
    ],
)
def test_refuses_repeated_name_ignoring_case(
    client: TestClient, group_id: str, first: str, second: str
) -> None:
    assert add(client, group_id, first).status_code == 201

    response = add(client, group_id, second)

    assert_error(response, 409, "participant_name_taken")
    assert response.json()["error"]["message"] == (
        "Já existe um participante com esse nome no grupo."
    )
    assert len(names(client, group_id)) == 1


@pytest.mark.parametrize(
    ("first", "second"),
    [
        ("João", "Joao"),  # acentos diferenciam
        ("Andre", "André"),
        ("Straße", "STRASSE"),  # lower() do PostgreSQL, não casefold()
        ("Ana", "Ana Maria"),
        ("❤", "❤\ufe0f"),  # limite conhecido do contrato
    ],
)
def test_accepts_different_names(
    client: TestClient, group_id: str, first: str, second: str
) -> None:
    assert add(client, group_id, first).status_code == 201
    assert add(client, group_id, second).status_code == 201
    assert names(client, group_id) == [first, second]


def test_accepts_same_name_in_another_group(client: TestClient, group_id: str) -> None:
    other = client.post("/groups", json={"name": "Outro"}).json()["id"]

    assert add(client, group_id, "Ana").status_code == 201
    assert add(client, other, "Ana").status_code == 201
    assert names(client, group_id) == ["Ana"]
    assert names(client, other) == ["Ana"]


def test_keeps_working_after_a_conflict(client: TestClient, group_id: str) -> None:
    add(client, group_id, "Ana")
    add(client, group_id, "ana")

    assert add(client, group_id, "Bia").status_code == 201
    assert names(client, group_id) == ["Ana", "Bia"]


def test_simultaneous_requests_create_a_single_participant(
    client: TestClient, group_id: str
) -> None:
    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(pool.map(lambda name: add(client, group_id, name), ["Ana", "ANA"] * 8))

    assert sorted(response.status_code for response in responses) == [201] + [409] * 15
    assert len(names(client, group_id)) == 1


def test_database_index_enforces_unique_name(
    client: TestClient, clean_database: Engine, group_id: str
) -> None:
    add(client, group_id, "João")
    insert = text("INSERT INTO participants (id, group_id, name) VALUES (:id, :group_id, 'JOÃO')")

    with pytest.raises(IntegrityError, match="uq_participants_group_id_lower_name"):
        with clean_database.begin() as connection:
            connection.execute(insert, {"id": uuid.uuid4(), "group_id": group_id})


@pytest.mark.parametrize("name", ["a" * 50, "\U0001f389" * 50, "Ana ❤\ufe0f"])
def test_accepts_names_at_the_edge(client: TestClient, group_id: str, name: str) -> None:
    response = add(client, group_id, name)

    assert response.status_code == 201
    assert response.json()["name"] == name


@pytest.mark.parametrize(
    ("name", "code"),
    [
        ("", "required"),
        (" \n ", "required"),
        (None, "required"),
        (1, "invalid_type"),
        ("a" * 51, "too_long"),
        ("Ana\u200b", "invalid_characters"),
        ("Ana\u200d", "invalid_characters"),
        ("An\u00ada", "invalid_characters"),
        ("Ana\ufe0f", "invalid_characters"),
        ("́", "invalid_characters"),
    ],
)
def test_rejects_invalid_name(client: TestClient, group_id: str, name: object, code: str) -> None:
    assert_field_errors(add(client, group_id, name), {"name": code})
    assert names(client, group_id) == []


def test_explains_the_participant_limit(client: TestClient, group_id: str) -> None:
    response = add(client, group_id, "a" * 51)

    message = response.json()["error"]["fields"][0]["message"]
    assert message == "O nome pode ter no máximo 50 caracteres."


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ([], {"body": "invalid_type"}),
        ({}, {"name": "required"}),
        ({"name": "Ana", "group_id": UNKNOWN_GROUP}, {"group_id": "unknown_field"}),
    ],
)
def test_rejects_invalid_body(
    client: TestClient, group_id: str, body: object, expected: dict[str, str]
) -> None:
    response = client.post(f"/groups/{group_id}/participants", json=body)

    assert_field_errors(response, expected)


@pytest.mark.parametrize("method", ["GET", "POST"])
def test_unknown_group(client: TestClient, method: str) -> None:
    response = client.request(
        method,
        f"/groups/{UNKNOWN_GROUP}/participants",
        json={"name": "Ana"} if method == "POST" else None,
    )

    assert_error(response, 404, "group_not_found")
    assert response.json()["error"]["message"] == "Grupo não encontrado."


@pytest.mark.parametrize("method", ["GET", "POST"])
@pytest.mark.parametrize("bad_id", ["1", "abc", UNKNOWN_GROUP + "0"])
def test_group_id_must_be_uuid(client: TestClient, method: str, bad_id: str) -> None:
    response = client.request(
        method,
        f"/groups/{bad_id}/participants",
        json={"name": "Ana"} if method == "POST" else None,
    )

    assert_field_errors(response, {"group_id": "invalid_format"})


def test_reports_group_id_and_name_together(client: TestClient) -> None:
    response = add(client, "abc", "")

    assert_field_errors(response, {"group_id": "invalid_format", "name": "required"})


def test_reports_one_error_per_field(client: TestClient) -> None:
    response = client.post("/groups/abc/participants", json={"name": "Ana", "group_id": "x"})

    assert_field_errors(response, {"group_id": "invalid_format"})


def test_validation_comes_before_group_lookup(client: TestClient) -> None:
    assert_field_errors(add(client, UNKNOWN_GROUP, ""), {"name": "required"})

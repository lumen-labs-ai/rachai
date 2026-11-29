import json
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from app.db import get_engine
from tests.helpers import assert_field_errors, assert_utc, take_ownership


def test_creates_group(client: TestClient) -> None:
    response = client.post("/groups", json={"name": "Viagem de férias"})

    assert response.status_code == 201
    body = response.json()
    assert set(body) == {"id", "name", "created_at", "role"}
    assert body["role"] == "owner"
    assert uuid.UUID(body["id"]).version == 4
    assert body["name"] == "Viagem de férias"
    assert_utc(body["created_at"])


def test_returns_and_stores_the_normalized_name(client: TestClient) -> None:
    response = client.post("/groups", json={"name": "  Repu\u0301blica \t\n  do   Ze\u0301 "})

    assert response.status_code == 201
    assert response.json()["name"] == "República do Zé"
    assert client.get("/groups").json()["items"] == [response.json()]


def test_lists_no_groups(client: TestClient) -> None:
    response = client.get("/groups")

    assert response.status_code == 200
    assert response.json() == {"items": []}


def test_lists_groups_from_newest_to_oldest(client: TestClient) -> None:
    created = [client.post("/groups", json={"name": name}).json() for name in ("A", "B", "C")]

    response = client.get("/groups")

    assert response.status_code == 200
    assert response.json() == {"items": created[::-1]}


def test_breaks_ties_by_id(client: TestClient, clean_database: Engine) -> None:
    ids = [uuid.UUID(int=number) for number in (3, 1, 2)]
    with clean_database.begin() as connection:
        for group_id in ids:
            connection.execute(
                text(
                    "INSERT INTO groups (id, name, created_at) "
                    "VALUES (:id, 'Empate', '2026-12-01T14:30:00Z')"
                ),
                {"id": group_id},
            )
    take_ownership(clean_database)

    items = client.get("/groups").json()["items"]

    assert [item["id"] for item in items] == [str(group_id) for group_id in sorted(ids)]


def test_answers_in_utc_whatever_the_connection_timezone(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PGTZ", "America/Sao_Paulo")
    get_engine().dispose()  # as conexões novas usam o fuso acima
    try:
        with get_engine().connect() as connection:
            assert connection.scalar(text("SHOW timezone")) == "America/Sao_Paulo"
        created = client.post("/groups", json={"name": "Fuso"}).json()
        listed = client.get("/groups").json()["items"][0]
    finally:
        get_engine().dispose()

    assert_utc(created["created_at"])
    assert listed["created_at"] == created["created_at"]


def test_accepts_repeated_group_name(client: TestClient) -> None:
    first = client.post("/groups", json={"name": "Churrasco"})
    second = client.post("/groups", json={"name": "Churrasco"})

    assert (first.status_code, second.status_code) == (201, 201)
    assert first.json()["id"] != second.json()["id"]
    assert len(client.get("/groups").json()["items"]) == 2


@pytest.mark.parametrize("name", ["a" * 80, "\U0001f389" * 80, "Ana \U0001f469\u200d\U0001f4bb"])
def test_accepts_names_at_the_edge(client: TestClient, name: str) -> None:
    response = client.post("/groups", json={"name": name})

    assert response.status_code == 201
    assert response.json()["name"] == name


@pytest.mark.parametrize(
    ("name", "code"),
    [
        ("", "required"),
        ("   ", "required"),
        (None, "required"),
        (123, "invalid_type"),
        (["Ana"], "invalid_type"),
        ("a" * 81, "too_long"),
        ("Ana\u200b", "invalid_characters"),
        ("Ana\u200d", "invalid_characters"),
        ("An\u00ada", "invalid_characters"),
        ("Ana\ufe0f", "invalid_characters"),
        ("Ana\x00", "invalid_characters"),
    ],
)
def test_rejects_invalid_name(client: TestClient, name: object, code: str) -> None:
    response = client.post("/groups", json={"name": name})

    assert_field_errors(response, {"name": code})
    assert client.get("/groups").json() == {"items": []}


def test_explains_the_group_limit(client: TestClient) -> None:
    response = client.post("/groups", json={"name": "a" * 81})

    message = response.json()["error"]["fields"][0]["message"]
    assert message == "O nome pode ter no máximo 80 caracteres."


def test_rejects_lone_surrogate_in_name(client: TestClient) -> None:
    # O JSON permite escrever um surrogate solto; ele não pode chegar ao banco.
    response = post_raw(client, b'{"name": "Ana\\ud800"}')

    assert_field_errors(response, {"name": "invalid_characters"})


def post_raw(client: TestClient, content: bytes, content_type: str = "application/json"):
    return client.post("/groups", content=content, headers={"Content-Type": content_type})


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        (None, {"body": "required"}),
        ([], {"body": "invalid_type"}),
        (["Ana"], {"body": "invalid_type"}),
        ("Ana", {"body": "invalid_type"}),
        (123, {"body": "invalid_type"}),
        ({}, {"name": "required"}),
        ({"name": "Ana", "owner": "x"}, {"owner": "unknown_field"}),
        ({"nome": "Ana"}, {"name": "required", "nome": "unknown_field"}),
        ({"name": "", "id": "x"}, {"name": "required", "id": "unknown_field"}),
    ],
)
def test_rejects_invalid_body(client: TestClient, body: object, expected: dict[str, str]) -> None:
    response = post_raw(client, json.dumps(body).encode())

    assert_field_errors(response, expected)


def test_rejects_missing_body(client: TestClient) -> None:
    assert_field_errors(client.post("/groups"), {"body": "required"})


@pytest.mark.parametrize(
    "content",
    [
        b"{",
        b'{"name": }',
        b"name=Ana",
        b'{"name": "Ana"} extra',
        b'{"name": "\xff"}',  # não é UTF-8
        b"[" * 60_000,  # aninhado demais para ser lido
    ],
)
def test_rejects_invalid_json(client: TestClient, content: bytes) -> None:
    assert_field_errors(post_raw(client, content), {"body": "invalid_json"})


def test_rejects_field_name_with_lone_surrogate(client: TestClient) -> None:
    response = post_raw(client, b'{"name": "Ana", "x\\ud800": 1}')

    assert_field_errors(response, {"body": "invalid_characters"})


@pytest.mark.parametrize("content_type", ["text/plain", "application/x-www-form-urlencoded"])
def test_only_reads_json_content_type(client: TestClient, content_type: str) -> None:
    # Sem login: um site qualquer não pode criar dados com uma requisição que dispensa preflight.
    response = post_raw(client, b'{"name": "Ana"}', content_type)

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "validation_error"
    assert client.get("/groups").json() == {"items": []}

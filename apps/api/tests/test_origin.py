"""Conferência de origem, CORS com cookies e cabeçalhos comuns."""

import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from app.config import cors_origins
from tests.helpers import EMAIL, PASSWORD, add_participants, assert_error, new_client

WEB_ORIGIN = "http://localhost:5173"
UNKNOWN_ID = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"
ACCOUNT = {"email": EMAIL, "password": PASSWORD}
API_DIR = Path(__file__).resolve().parent.parent

BAD_ORIGINS = [
    "http://exemplo.invalid",
    "null",
    "",
    "http://localhost:5173/",
    "HTTP://LOCALHOST:5173",
    "https://localhost:5173",
    "http://localhost",
    "http://localhost:8001",
    "https://localhost:8000",
    "http://localhost:8000.exemplo.invalid",
    "http://127.0.0.1:5173",
    "http://0.0.0.0:8000",
    "http://192.168.0.10:8000",
    "https://testserver",  # o próprio endereço do pedido não basta
]


@pytest.mark.parametrize("origin", [WEB_ORIGIN, "http://localhost:8000", "http://127.0.0.1:8000"])
def test_accepts_the_listed_origins(anonymous: TestClient, origin: str) -> None:
    response = anonymous.post("/auth/register", json=ACCOUNT, headers={"Origin": origin})

    assert response.status_code == 201


def test_without_origin_there_is_no_check(anonymous: TestClient) -> None:
    assert anonymous.post("/auth/register", json=ACCOUNT).status_code == 201


@pytest.mark.parametrize("origin", BAD_ORIGINS)
def test_refuses_other_origins_without_effect(
    anonymous: TestClient, clean_database: Engine, origin: str
) -> None:
    response = anonymous.post("/auth/register", json=ACCOUNT, headers={"Origin": origin})

    assert_error(response, 403, "origin_not_allowed")
    assert response.json()["error"]["message"] == "Origem não aceita."
    assert "set-cookie" not in response.headers
    assert "access-control-allow-origin" not in response.headers
    with clean_database.connect() as connection:
        assert connection.scalar(text("SELECT count(*) FROM users")) == 0


@pytest.mark.parametrize("host", ["outro.invalid:8000", "192.168.0.10:8000", "testserver"])
def test_the_host_header_is_not_trusted(anonymous: TestClient, host: str) -> None:
    response = anonymous.post(
        "/auth/register", json=ACCOUNT, headers={"Host": host, "Origin": f"http://{host}"}
    )

    assert_error(response, 403, "origin_not_allowed")


def test_every_origin_header_must_be_accepted(anonymous: TestClient) -> None:
    response = anonymous.post(
        "/auth/register",
        json=ACCOUNT,
        headers=[("Origin", WEB_ORIGIN), ("Origin", "http://exemplo.invalid")],
    )

    assert_error(response, 403, "origin_not_allowed")


def test_a_foreign_page_changes_nothing(client: TestClient, group_id: str) -> None:
    (person,) = add_participants(client, group_id, "Ana")
    body = {"description": "Mercado", "amount_cents": 100, "paid_by_id": person}
    expense = client.post(f"/groups/{group_id}/expenses", json=body).json()
    base = f"/groups/{group_id}"
    foreign = {"Origin": "http://exemplo.invalid"}

    attempts = [
        client.post("/groups", json={"name": "Invasor"}, headers=foreign),
        client.post(f"{base}/participants", json={"name": "Invasor"}, headers=foreign),
        client.put(
            f"{base}/expenses/{expense['id']}", json={**body, "version": 1}, headers=foreign
        ),
        client.delete(f"{base}/expenses/{expense['id']}?version=1", headers=foreign),
        client.post("/auth/logout", headers=foreign),
    ]

    for response in attempts:
        assert_error(response, 403, "origin_not_allowed")
    assert client.get("/auth/me").status_code == 200
    assert len(client.get("/groups").json()["items"]) == 1
    assert len(client.get(f"{base}/participants").json()["items"]) == 1
    assert client.get(f"{base}/expenses").json() == {"items": [expense]}


def test_reading_is_not_blocked(client: TestClient) -> None:
    # Sem CORS, o navegador não entrega a resposta à página de fora.
    response = client.get("/groups", headers={"Origin": "http://exemplo.invalid"})

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


# Ordem de verificação: tamanho, origem, sessão e formato.


def test_size_comes_before_origin() -> None:
    response = new_client().post(
        "/groups",
        content=b"x" * 65_537,
        headers={"Origin": "http://exemplo.invalid", "Content-Type": "application/json"},
    )

    assert_error(response, 413, "payload_too_large")


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("POST", "/groups"),  # antes do 401
        ("POST", "/auth/login"),  # antes do 400
        ("PUT", f"/groups/abc/expenses/{UNKNOWN_ID}"),
        ("DELETE", f"/groups/{UNKNOWN_ID}/members/{UNKNOWN_ID}"),
        ("POST", "/nada"),  # antes do 404 de rota
    ],
)
def test_origin_comes_before_session_and_format(method: str, path: str) -> None:
    response = new_client().request(
        method, path, json={}, headers={"Origin": "http://exemplo.invalid"}
    )

    assert_error(response, 403, "origin_not_allowed")


# CORS com cookies


@pytest.mark.parametrize("method", ["GET", "POST", "PUT", "DELETE"])
def test_preflight_allows_credentials(method: str) -> None:
    response = new_client().options(
        "/groups", headers={"Origin": WEB_ORIGIN, "Access-Control-Request-Method": method}
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN
    assert response.headers["access-control-allow-credentials"] == "true"


@pytest.mark.parametrize("path", ["/health", "/auth/me"])
def test_responses_allow_credentials_and_expose_retry_after(path: str) -> None:
    response = new_client().get(path, headers={"Origin": WEB_ORIGIN})

    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN
    assert response.headers["access-control-allow-credentials"] == "true"
    assert response.headers["access-control-expose-headers"] == "Retry-After"


def test_the_docs_origins_do_not_get_cors() -> None:
    # `/docs` é da própria API: só entra na conferência de origem, e não no CORS.
    response = new_client().get("/health", headers={"Origin": "http://127.0.0.1:8000"})

    assert "access-control-allow-origin" not in response.headers


@pytest.mark.parametrize("value", ["*", "http://localhost:5173,*", "http://*.exemplo.com"])
def test_refuses_wildcard_origins(monkeypatch: pytest.MonkeyPatch, value: str) -> None:
    monkeypatch.setenv("CORS_ORIGINS", value)

    with pytest.raises(RuntimeError, match="CORS_ORIGINS"):
        cors_origins()


def test_the_api_does_not_start_with_a_wildcard() -> None:
    result = subprocess.run(
        [sys.executable, "-c", "import app.main"],
        cwd=API_DIR,
        env={**os.environ, "CORS_ORIGINS": "*"},
        capture_output=True,
        text=True,
        timeout=60,
    )

    assert result.returncode != 0
    assert "CORS_ORIGINS" in result.stderr


# Sem cache


@pytest.mark.parametrize(
    ("method", "path", "options", "status"),
    [
        ("GET", "/health", {}, 200),
        ("GET", "/docs", {}, 200),
        ("GET", "/openapi.json", {}, 200),
        ("GET", "/auth/me", {}, 401),
        ("GET", "/nada", {}, 404),
        ("PATCH", "/health", {}, 405),
        ("POST", "/groups", {"content": b"x" * 65_537}, 413),
        ("POST", "/groups", {"headers": {"Origin": "null"}}, 403),
        (
            "OPTIONS",
            "/groups",
            {"headers": {"Origin": WEB_ORIGIN, "Access-Control-Request-Method": "POST"}},
            200,
        ),
    ],
)
def test_no_response_is_cached(method: str, path: str, options: dict, status: int) -> None:
    response = new_client().request(method, path, **options)

    assert response.status_code == status
    assert response.headers.get_list("cache-control") == ["no-store"]


def test_session_responses_are_not_cached(anonymous: TestClient) -> None:
    registered = anonymous.post("/auth/register", json=ACCOUNT)
    groups = anonymous.get("/groups")
    logged_out = anonymous.post("/auth/logout")

    for response in (registered, groups, logged_out):
        assert response.headers["cache-control"] == "no-store"

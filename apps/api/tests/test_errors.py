"""Erros que não são de um campo, CORS e a documentação em `/docs`."""

import logging
import uuid

import pytest
from fastapi.testclient import TestClient

from app import errors
from app.main import app
from app.models import User
from app.routers.common import current_user
from app.services import groups as groups_service
from tests.helpers import assert_error, assert_field_errors

WEB_ORIGIN = "http://localhost:5173"

# Estes testes não precisam de banco.
client = TestClient(app)


@pytest.mark.parametrize("path", ["/nada", "/groups/", "/groups/abc/nada", "/groups//participants"])
def test_unknown_route(path: str) -> None:
    assert_error(client.get(path), 404, "not_found")


@pytest.mark.parametrize(
    ("method", "path"),
    [("DELETE", "/groups"), ("PUT", "/groups/abc/participants"), ("POST", "/health")],
)
def test_method_not_allowed(method: str, path: str) -> None:
    response = client.request(method, path)

    assert_error(response, 405, "method_not_allowed")
    assert response.headers["allow"]


def test_unexpected_failure_hides_details(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    typed_by_someone = "Fulano"

    def fail(*args: object) -> None:
        raise RuntimeError(f"falha com {typed_by_someone}")

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@127.0.0.1:1/x")
    monkeypatch.setattr(groups_service, "list_groups", fail)
    # Passa pela sessão sem banco, para a falha acontecer dentro da rota.
    monkeypatch.setitem(
        app.dependency_overrides, current_user, lambda: User(id=uuid.uuid4(), email="x@x.com")
    )

    with caplog.at_level(logging.ERROR):
        response = client.get("/groups", headers={"Origin": WEB_ORIGIN})

    assert_error(response, 500, "internal_error")
    assert "Fulano" not in response.text
    # O navegador precisa conseguir ler o erro.
    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN
    # O log ajuda a achar a falha, sem repetir a mensagem, que pode ter dados digitados.
    assert "RuntimeError" in caplog.text
    assert "Fulano" not in caplog.text


@pytest.mark.parametrize("method", ["GET", "POST", "PUT", "DELETE"])
def test_preflight_allows_web_origin(method: str) -> None:
    response = client.options(
        "/groups",
        headers={
            "Origin": WEB_ORIGIN,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": "content-type",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN
    assert method in response.headers["access-control-allow-methods"]
    assert "content-type" in response.headers["access-control-allow-headers"].lower()


def test_cors_allows_only_the_contract_methods() -> None:
    response = client.options(
        "/groups", headers={"Origin": WEB_ORIGIN, "Access-Control-Request-Method": "PATCH"}
    )

    assert response.status_code == 400
    assert response.headers["access-control-allow-methods"] == "GET, POST, PUT, DELETE"


def test_preflight_refuses_other_origin() -> None:
    response = client.options(
        "/groups",
        headers={"Origin": "http://exemplo.invalid", "Access-Control-Request-Method": "POST"},
    )

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_error_response_has_cors_header() -> None:
    response = client.get("/nada", headers={"Origin": WEB_ORIGIN})

    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN


def test_missing_field_without_its_own_message_is_still_a_400(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delitem(errors.MISSING_MESSAGES, "email")
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@127.0.0.1:1/x")

    response = client.post("/auth/register", json={"password": "x" * 15})

    assert_field_errors(response, {"email": "required"})
    assert response.json()["error"]["fields"][0]["message"] == "Campo obrigatório."


def test_docs_show_400_instead_of_422() -> None:
    for _ in range(2):  # a segunda vez usa o resultado guardado
        schema = client.get("/openapi.json").json()

    responses = {
        (path, method): set(operation["responses"])
        for path, operations in schema["paths"].items()
        for method, operation in operations.items()
    }
    group = "/groups/{group_id}"
    expense = group + "/expenses/{expense_id}"
    participant = group + "/participants/{participant_id}"
    assert responses == {
        ("/auth/register", "post"): {"201", "400", "403", "409", "413", "429"},
        ("/auth/login", "post"): {"200", "400", "401", "403", "413", "429"},
        ("/auth/logout", "post"): {"204", "403"},
        ("/auth/me", "get"): {"200", "401"},
        ("/groups", "post"): {"201", "400", "401", "403", "413"},
        ("/groups", "get"): {"200", "401"},
        (group + "/members", "get"): {"200", "400", "401", "404"},
        (group + "/members", "post"): {"201", "400", "401", "403", "404", "409", "413", "429"},
        (group + "/members/{user_id}", "delete"): {"204", "400", "401", "403", "404", "409"},
        (group + "/participants", "post"): {"201", "400", "401", "403", "404", "409", "413"},
        (group + "/participants", "get"): {"200", "400", "401", "404"},
        (group + "/expenses", "post"): {"201", "400", "401", "403", "404", "413"},
        (group + "/expenses", "get"): {"200", "400", "401", "404"},
        (group + "/balances", "get"): {"200", "400", "401", "404"},
        (expense, "put"): {"200", "400", "401", "403", "404", "409", "413"},
        (expense, "delete"): {"204", "400", "401", "403", "404", "409"},
        (group, "put"): {"200", "400", "401", "403", "404", "413"},
        (group, "delete"): {"204", "400", "401", "403", "404"},
        (participant, "put"): {"200", "400", "401", "403", "404", "409", "413"},
        (participant, "delete"): {"204", "400", "401", "403", "404", "409"},
        (group + "/payments", "get"): {"200", "400", "401", "404"},
        (group + "/payments", "post"): {"201", "400", "401", "403", "404", "409", "413"},
        (group + "/payments/{payment_id}/cancel", "post"): {"200", "400", "401", "403", "404"},
        ("/health", "get"): {"200"},
    }
    assert "ErrorResponse" in schema["components"]["schemas"]
    assert "HTTPValidationError" not in str(schema)
    assert client.get("/docs").status_code == 200

from datetime import datetime, timedelta

from httpx2 import Response


def assert_error(response: Response, status: int, code: str) -> None:
    """Erro sem campo: `fields` vem sempre presente e vazio."""
    assert response.status_code == status, response.text
    body = response.json()
    assert set(body) == {"error"}
    assert set(body["error"]) == {"code", "message", "fields"}
    assert body["error"]["code"] == code
    assert body["error"]["message"]
    assert body["error"]["fields"] == []


def assert_field_errors(response: Response, expected: dict[str, str]) -> None:
    """Erro de validação (`400`) com exatamente os campos e códigos esperados."""
    assert response.status_code == 400, response.text
    error = response.json()["error"]
    assert error["code"] == "validation_error"
    assert error["message"] == "Dados inválidos."
    assert [(item["field"], item["code"]) for item in error["fields"]] == list(expected.items())
    assert all(set(item) == {"field", "code", "message"} for item in error["fields"])
    assert all(item["message"] for item in error["fields"])


def assert_utc(value: str) -> None:
    assert value.endswith("Z"), value
    assert datetime.fromisoformat(value).utcoffset() == timedelta(0)

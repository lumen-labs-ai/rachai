"""Cadastro, login, sair e sessão (docs/api.md, "Autenticação"; ADR 0008)."""

import hashlib
import json
import logging
from datetime import UTC, datetime, timedelta

import pytest
from argon2 import PasswordHasher
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from app.services import accounts, passwords
from tests.helpers import (
    EMAIL,
    PASSWORD,
    assert_error,
    assert_field_errors,
    assert_utc,
    new_client,
    register,
)

COOKIE = "rachai_session"
ACCOUNT = {"email": EMAIL, "password": PASSWORD}


def post_raw(client: TestClient, path: str, content: str):
    return client.post(path, content=content, headers={"Content-Type": "application/json"})


def cookie_of(response) -> tuple[str, dict[str, str]]:
    """O valor e os atributos (em minúsculas) do cookie de sessão enviado na resposta."""
    (header,) = response.headers.get_list("set-cookie")
    first, *rest = [part.strip() for part in header.split(";")]
    name, _, value = first.partition("=")
    assert name == COOKIE
    attributes = {key.lower(): item for key, _, item in (part.partition("=") for part in rest)}
    return value.strip('"'), attributes


def rows(engine: Engine, query: str) -> list:
    with engine.connect() as connection:
        return connection.execute(text(query)).all()


def with_token(token: str) -> TestClient:
    client = new_client()
    client.cookies.set(COOKIE, token)
    return client


@pytest.fixture
def now(monkeypatch: pytest.MonkeyPatch):
    """Relógio controlado das sessões: `now.value` é a hora atual."""

    class Clock:
        value = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)

    monkeypatch.setattr(accounts, "utcnow", lambda: Clock.value)
    return Clock


# Cadastro


def test_registers_and_opens_a_session(anonymous: TestClient) -> None:
    response = anonymous.post("/auth/register", json=ACCOUNT)

    assert response.status_code == 201
    body = response.json()
    assert set(body) == {"id", "email", "created_at"}
    assert body["email"] == EMAIL
    assert_utc(body["created_at"])
    assert anonymous.get("/auth/me").json() == body
    assert PASSWORD not in response.text


def test_session_cookie_attributes(anonymous: TestClient) -> None:
    token, attributes = cookie_of(anonymous.post("/auth/register", json=ACCOUNT))

    assert len(token) == 43  # 256 bits em base64 sem preenchimento
    assert set(attributes) == {"httponly", "samesite", "path", "max-age", "secure"}
    assert attributes["samesite"].lower() == "lax"
    assert attributes["path"] == "/"
    assert attributes["max-age"] == "604800"


@pytest.mark.parametrize(
    ("value", "secure"),
    [("false", False), ("FALSE", False), ("true", True), ("0", True), ("", True), ("nao", True)],
)
def test_secure_is_only_omitted_when_disabled(
    anonymous: TestClient, monkeypatch: pytest.MonkeyPatch, value: str, secure: bool
) -> None:
    monkeypatch.setenv("SESSION_COOKIE_SECURE", value)

    registered = anonymous.post("/auth/register", json=ACCOUNT)
    logged_out = anonymous.post("/auth/logout")

    assert ("secure" in cookie_of(registered)[1]) is secure
    assert ("secure" in cookie_of(logged_out)[1]) is secure


def test_stores_only_hashes(anonymous: TestClient, clean_database: Engine) -> None:
    token, _ = cookie_of(anonymous.post("/auth/register", json=ACCOUNT))

    ((stored,),) = rows(clean_database, "SELECT password_hash FROM users")
    ((token_hash,),) = rows(clean_database, "SELECT token_hash FROM sessions")
    assert stored.startswith("$argon2id$v=19$m=19456,t=2,p=1$")
    assert token_hash == hashlib.sha256(token.encode()).hexdigest()
    # Nem a senha nem o token aparecem em coluna alguma.
    for table in ("users", "sessions", "group_members", "groups"):
        for (line,) in rows(clean_database, f"SELECT t::text FROM {table} t"):
            assert PASSWORD not in line
            assert token not in line


def test_normalizes_the_email_for_register_and_login(anonymous: TestClient) -> None:
    typed = {"email": "  Ana@Exemplo.com ", "password": PASSWORD}

    registered = anonymous.post("/auth/register", json=typed)
    logged_in = new_client().post("/auth/login", json={**typed, "email": "ANA@EXEMPLO.COM"})

    assert registered.json()["email"] == "ana@exemplo.com"
    assert logged_in.status_code == 200
    assert logged_in.json() == registered.json()


@pytest.mark.parametrize("email", [EMAIL, " ANA@exemplo.COM "])
def test_refuses_a_taken_email(anonymous: TestClient, clean_database: Engine, email: str) -> None:
    register(new_client())

    response = anonymous.post("/auth/register", json={"email": email, "password": "x" * 20})

    assert_error(response, 409, "email_taken")
    assert response.json()["error"]["message"] == "Já existe uma conta com esse e-mail."
    assert "set-cookie" not in response.headers
    assert len(rows(clean_database, "SELECT * FROM users")) == 1
    assert len(rows(clean_database, "SELECT * FROM sessions")) == 1


@pytest.mark.parametrize(
    "email",
    [
        "a@b.co",
        "a.b_c%d+e-f@sub-dominio.exemplo.com.br",
        "123@456.789",
        "a" * 64 + "@exemplo.com",
    ],
)
def test_accepts_email(anonymous: TestClient, email: str) -> None:
    response = anonymous.post("/auth/register", json={**ACCOUNT, "email": email})

    assert response.status_code == 201, response.text
    assert response.json()["email"] == email


def test_email_limit_is_254(anonymous: TestClient) -> None:
    exact = "a" * 64 + "@" + "b" * 63 + "." + "c" * 63 + "." + "d" * 61

    assert len(exact) == 254
    assert anonymous.post("/auth/register", json={**ACCOUNT, "email": exact}).status_code == 201
    above = anonymous.post("/auth/register", json={**ACCOUNT, "email": exact + "d"})
    assert_field_errors(above, {"email": "too_long"})


@pytest.mark.parametrize(
    ("email", "code"),
    [
        (None, "required"),
        ("", "required"),
        ("   ", "required"),
        (1, "invalid_type"),
        (["ana@exemplo.com"], "invalid_type"),
        ("ana", "invalid_format"),
        ("ana@exemplo", "invalid_format"),
        ("joão@exemplo.com", "invalid_format"),
        ("ana@exemplo.côm", "invalid_format"),
        ("@exemplo.com", "invalid_format"),
        ("ana@", "invalid_format"),
        ("ana@@exemplo.com", "invalid_format"),
        ("a@b@exemplo.com", "invalid_format"),
        ("ana maria@exemplo.com", "invalid_format"),
        ("ana@exemplo..com", "invalid_format"),
        ("ana@.com", "invalid_format"),
        ("ana@exemplo.com.", "invalid_format"),
        ("ana@ex_emplo.com", "invalid_format"),
        ("ana\x00@exemplo.com", "invalid_format"),
        ("a" * 65 + "@exemplo.com", "invalid_format"),
        # O sinal de kelvin vira `k` em minúsculas: é recusado antes disso.
        ("Karina@exemplo.com", "invalid_format"),
        ("a" * 250 + "@exemplo.com", "too_long"),
    ],
)
def test_rejects_invalid_email(anonymous: TestClient, email: object, code: str) -> None:
    response = anonymous.post("/auth/register", json={**ACCOUNT, "email": email})

    assert_field_errors(response, {"email": code})
    assert "set-cookie" not in response.headers


@pytest.mark.parametrize(
    "password",
    [
        "a" * 5,
        "12345",  # sem exigência de composição
        "abcde",
        "a b c",
        "a" * 128,
        "\U0001f511" * 5,  # o limite conta code points
        "\U0001f511" * 128,
        "a\u0303" * 5,  # 10 antes do NFC, 5 depois
        "a\u0303" * 128,
        "  senha com espaco nas pontas  ",
        "so letras sem numero nem simbolo",
        "\u200d" * 5,  # não é caractere de controle
        "      x        ",
    ],
)
def test_accepts_password(anonymous: TestClient, password: str) -> None:
    response = anonymous.post("/auth/register", json={**ACCOUNT, "password": password})

    assert response.status_code == 201, response.text
    login = new_client().post("/auth/login", json={**ACCOUNT, "password": password})
    assert login.status_code == 200


@pytest.mark.parametrize(
    ("password", "code"),
    [
        (None, "required"),
        ("", "required"),
        (" " * 20, "required"),
        ("\u00a0\u3000" * 10, "required"),
        (123456789012345, "invalid_type"),
        (["x" * 5], "invalid_type"),
        ("a" * 4, "too_short"),
        ("1", "too_short"),
        ("Ab1!", "too_short"),
        ("a\u0303" * 4, "too_short"),
        ("a" * 129, "too_long"),
        ("senha com\nquebra de linha", "invalid_characters"),
        ("senha com\ttabulacao aqui", "invalid_characters"),
        ("\n" * 20, "invalid_characters"),
        ("senha com nulo \x00 no meio", "invalid_characters"),
        ("senha com \x9f controle", "invalid_characters"),
        ("senha com surrogate \ud800", "invalid_characters"),
    ],
)
def test_rejects_invalid_password(anonymous: TestClient, password: object, code: str) -> None:
    # `json.dumps` escreve o surrogate como escape, como um cliente faria.
    response = post_raw(anonymous, "/auth/register", json.dumps({**ACCOUNT, "password": password}))

    assert_field_errors(response, {"password": code})


@pytest.mark.parametrize(("size", "status"), [(4, 400), (5, 201), (128, 201), (129, 400)])
def test_password_size_limits(anonymous: TestClient, size: int, status: int) -> None:
    response = anonymous.post("/auth/register", json={**ACCOUNT, "password": "a" * size})

    assert response.status_code == status, response.text


def test_an_account_created_with_a_long_password_keeps_logging_in(
    anonymous: TestClient, clean_database: Engine
) -> None:
    # Como uma conta de antes da mudança: o hash já está no banco, e o login não tem mínimo.
    old = "frase longa criada com a regra anterior"
    register(new_client(), password="outra senha qualquer")
    stored = PasswordHasher(time_cost=2, memory_cost=19_456, parallelism=1).hash(old)
    with clean_database.begin() as connection:
        connection.execute(text("UPDATE users SET password_hash = :hash"), {"hash": stored})

    response = anonymous.post("/auth/login", json={**ACCOUNT, "password": old})

    assert response.status_code == 200


def test_password_is_not_trimmed(anonymous: TestClient) -> None:
    password = "  senha com espaco nas pontas  "
    anonymous.post("/auth/register", json={**ACCOUNT, "password": password})

    trimmed = new_client().post("/auth/login", json={**ACCOUNT, "password": password.strip()})

    assert_error(trimmed, 401, "invalid_credentials")


def test_password_is_normalized_for_login(anonymous: TestClient) -> None:
    composed = "coração de melancia"
    decomposed = "corac\u0327a\u0303o de melancia"
    anonymous.post("/auth/register", json={**ACCOUNT, "password": composed})

    response = new_client().post("/auth/login", json={**ACCOUNT, "password": decomposed})

    assert response.status_code == 200


def test_explains_the_register_errors(anonymous: TestClient) -> None:
    missing = anonymous.post("/auth/register", json={})
    short = anonymous.post("/auth/register", json={"email": "ana", "password": "zqxw"})
    extra = anonymous.post("/auth/register", json={**ACCOUNT, "role": "owner"})

    assert_field_errors(missing, {"email": "required", "password": "required"})
    assert [item["message"] for item in missing.json()["error"]["fields"]] == [
        "Informe o e-mail.",
        "Informe a senha.",
    ]
    assert [item["message"] for item in short.json()["error"]["fields"]] == [
        "Informe um e-mail válido.",
        "A senha precisa ter pelo menos 5 caracteres.",
    ]
    assert_field_errors(extra, {"role": "unknown_field"})
    assert "zqxw" not in short.text


@pytest.mark.parametrize("path", ["/auth/register", "/auth/login"])
@pytest.mark.parametrize("content_type", ["text/plain", "application/x-www-form-urlencoded"])
def test_only_reads_json(
    anonymous: TestClient, clean_database: Engine, path: str, content_type: str
) -> None:
    response = anonymous.post(
        path, content=json.dumps(ACCOUNT), headers={"Content-Type": content_type}
    )

    assert response.status_code == 400
    assert "set-cookie" not in response.headers
    assert rows(clean_database, "SELECT * FROM users") == []


# Login


def test_logs_in(anonymous: TestClient) -> None:
    account = register(new_client())

    response = anonymous.post("/auth/login", json=ACCOUNT)

    assert response.status_code == 200
    assert response.json() == account
    _, attributes = cookie_of(response)
    assert attributes["max-age"] == "604800"
    assert anonymous.get("/auth/me").json() == account


@pytest.mark.parametrize(
    "credentials",
    [
        {"email": EMAIL, "password": "outra senha bem comprida"},
        {"email": "ninguem@exemplo.com", "password": PASSWORD},
        {"email": EMAIL, "password": "curta"},
        {"email": EMAIL, "password": "senha com\x00nulo"},
        {"email": EMAIL, "password": "senha com surrogate \ud800"},
        {"email": "ana", "password": PASSWORD},
        {"email": "ana@exemplo", "password": PASSWORD},
        {"email": "joão@exemplo.com", "password": PASSWORD},
        {"email": "ana\x00@exemplo.com", "password": PASSWORD},
        {"email": "ana\ud800@exemplo.com", "password": PASSWORD},
    ],
)
def test_every_wrong_credential_gets_the_same_answer(
    anonymous: TestClient, credentials: dict
) -> None:
    register(new_client())

    response = post_raw(anonymous, "/auth/login", json.dumps(credentials))

    assert response.status_code == 401, response.text
    assert response.json() == {
        "error": {
            "code": "invalid_credentials",
            "message": "E-mail ou senha incorretos.",
            "fields": [],
        }
    }
    assert "set-cookie" not in response.headers


@pytest.mark.parametrize("email", [EMAIL, "ninguem@exemplo.com", "nem-e-um-email"])
def test_computes_a_hash_whether_or_not_the_account_exists(
    anonymous: TestClient, monkeypatch: pytest.MonkeyPatch, email: str
) -> None:
    register(new_client())
    checked: list[str] = []
    real = passwords._hasher

    class Spy:
        def verify(self, stored_hash: str, secret: bytes) -> bool:
            checked.append(stored_hash)
            return real.verify(stored_hash, secret)

    monkeypatch.setattr(passwords, "_hasher", Spy())

    anonymous.post("/auth/login", json={"email": email, "password": "senha errada comprida"})

    (stored,) = checked
    assert stored.startswith("$argon2id$v=19$m=19456,t=2,p=1$")
    assert (stored == passwords._FAKE_HASH) is (email != EMAIL)


@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({}, {"email": "required", "password": "required"}),
        ({"email": None, "password": None}, {"email": "required", "password": "required"}),
        ({"email": "  ", "password": "   "}, {"email": "required", "password": "required"}),
        ({"email": 1, "password": 2}, {"email": "invalid_type", "password": "invalid_type"}),
        (
            {"email": "a" * 243 + "@exemplo.com", "password": "a" * 129},
            {"email": "too_long", "password": "too_long"},
        ),
        ({**ACCOUNT, "remember": True}, {"remember": "unknown_field"}),
    ],
)
def test_rejects_invalid_login_body(
    anonymous: TestClient, body: dict, expected: dict[str, str]
) -> None:
    assert_field_errors(anonymous.post("/auth/login", json=body), expected)


def test_each_login_opens_a_new_session(clean_database: Engine) -> None:
    phone, laptop = new_client(), new_client()
    register(phone)

    laptop.post("/auth/login", json=ACCOUNT)

    assert phone.get("/auth/me").status_code == 200
    assert laptop.get("/auth/me").status_code == 200
    assert phone.cookies[COOKIE] != laptop.cookies[COOKIE]
    assert len(rows(clean_database, "SELECT * FROM sessions")) == 2


@pytest.mark.parametrize("path", ["/auth/login", "/auth/register"])
def test_ends_the_session_that_came_with_the_request(
    anonymous: TestClient, clean_database: Engine, path: str
) -> None:
    register(anonymous)
    old = anonymous.cookies[COOKIE]
    email = EMAIL if path == "/auth/login" else "bia@exemplo.com"

    response = anonymous.post(path, json={**ACCOUNT, "email": email})

    assert response.status_code in (200, 201)
    assert anonymous.cookies[COOKIE] != old
    assert_error(with_token(old).get("/auth/me"), 401, "not_authenticated")
    assert len(rows(clean_database, "SELECT * FROM sessions")) == 1


def test_a_failed_login_keeps_the_current_session(anonymous: TestClient) -> None:
    register(anonymous)

    anonymous.post("/auth/login", json={**ACCOUNT, "password": "senha errada comprida"})

    assert anonymous.get("/auth/me").status_code == 200


def test_login_deletes_only_the_expired_sessions_of_the_account(
    clean_database: Engine, now
) -> None:
    register(new_client())
    register(new_client(), "bia@exemplo.com")
    now.value += timedelta(days=8)
    new_client().post("/auth/login", json=ACCOUNT)

    owners = rows(
        clean_database,
        "SELECT email, expires_at FROM sessions JOIN users ON users.id = user_id ORDER BY email",
    )

    assert [email for email, _ in owners] == [EMAIL, "bia@exemplo.com"]
    assert owners[0].expires_at == now.value + timedelta(days=7)


def test_login_updates_a_hash_with_old_parameters(
    anonymous: TestClient, clean_database: Engine
) -> None:
    register(new_client())
    weak = PasswordHasher(time_cost=1, memory_cost=8, parallelism=1).hash(PASSWORD)
    with clean_database.begin() as connection:
        connection.execute(text("UPDATE users SET password_hash = :hash"), {"hash": weak})

    assert anonymous.post("/auth/login", json=ACCOUNT).status_code == 200

    ((stored,),) = rows(clean_database, "SELECT password_hash FROM users")
    assert stored.startswith("$argon2id$v=19$m=19456,t=2,p=1$")
    assert new_client().post("/auth/login", json=ACCOUNT).status_code == 200


# Sessão, `me` e sair


@pytest.mark.parametrize("token", [None, "", "desconhecido", "a" * 4000, "ç"])
def test_me_needs_a_valid_session(anonymous: TestClient, token: str | None) -> None:
    headers = {} if token is None else {"Cookie": f"{COOKIE}={token}".encode("latin-1")}

    response = anonymous.get("/auth/me", headers=headers)

    assert_error(response, 401, "not_authenticated")
    assert response.json()["error"]["message"] == "Entre na sua conta para continuar."


def test_the_stored_hash_is_not_a_token(anonymous: TestClient, clean_database: Engine) -> None:
    register(new_client())
    ((token_hash,),) = rows(clean_database, "SELECT token_hash FROM sessions")

    assert with_token(token_hash).get("/auth/me").status_code == 401


def test_session_lasts_7_days_without_renewal(anonymous: TestClient, now) -> None:
    start = now.value
    register(anonymous)

    for moment in (timedelta(days=3), timedelta(days=6), timedelta(days=7, seconds=-1)):
        now.value = start + moment
        assert anonymous.get("/auth/me").status_code == 200
        assert anonymous.get("/groups").status_code == 200
        assert "set-cookie" not in anonymous.get("/auth/me").headers
    for moment in (timedelta(days=7), timedelta(days=30)):
        now.value = start + moment
        assert_error(anonymous.get("/auth/me"), 401, "not_authenticated")
        assert_error(anonymous.get("/groups"), 401, "not_authenticated")


def test_logout_ends_the_session_on_the_server(
    anonymous: TestClient, clean_database: Engine
) -> None:
    register(anonymous)
    token = anonymous.cookies[COOKIE]

    response = anonymous.post("/auth/logout")

    assert response.status_code == 204
    assert response.content == b""
    value, attributes = cookie_of(response)
    assert value == ""
    assert attributes["max-age"] == "0"
    assert attributes["path"] == "/"
    assert COOKIE not in anonymous.cookies
    # Quem guardou o token não entra mais.
    assert_error(with_token(token).get("/auth/me"), 401, "not_authenticated")
    assert rows(clean_database, "SELECT * FROM sessions") == []


def test_logout_ends_only_the_current_session(clean_database: Engine) -> None:
    phone, laptop = new_client(), new_client()
    register(phone)
    laptop.post("/auth/login", json=ACCOUNT)

    phone.post("/auth/logout")

    assert phone.get("/auth/me").status_code == 401
    assert laptop.get("/auth/me").status_code == 200


@pytest.mark.parametrize("token", [None, "desconhecido"])
def test_logout_without_a_session_answers_the_same(
    anonymous: TestClient, token: str | None
) -> None:
    if token:
        anonymous.cookies.set(COOKIE, token)

    response = anonymous.post("/auth/logout")

    assert response.status_code == 204
    assert cookie_of(response)[1]["max-age"] == "0"


def test_logout_with_an_expired_session(anonymous: TestClient, now) -> None:
    register(anonymous)
    now.value += timedelta(days=8)

    assert anonymous.post("/auth/logout").status_code == 204


@pytest.mark.parametrize("method", ["GET", "PUT", "DELETE"])
def test_auth_routes_only_accept_their_method(anonymous: TestClient, method: str) -> None:
    assert_error(anonymous.request(method, "/auth/login"), 405, "method_not_allowed")


# Logs


def test_logs_have_no_email_password_or_token(
    anonymous: TestClient, caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    with caplog.at_level(logging.DEBUG):
        register(anonymous)
        token = anonymous.cookies[COOKIE]
        new_client().post("/auth/register", json=ACCOUNT)
        new_client().post("/auth/login", json={**ACCOUNT, "password": "senha errada comprida"})
        new_client().post("/auth/login", json=ACCOUNT)
        anonymous.get("/auth/me")

        def fail(*args: object, **kwargs: object) -> None:
            raise RuntimeError(f"falha com {EMAIL} e {PASSWORD}")

        monkeypatch.setattr(accounts, "_open_session", fail)
        broken = new_client().post("/auth/login", json=ACCOUNT)

    assert_error(broken, 500, "internal_error")
    # Os logs do cliente de teste (httpx) não são da API.
    logged = "\n".join(
        record.getMessage() for record in caplog.records if not record.name.startswith("httpx")
    )
    assert "RuntimeError" in logged
    for secret in (EMAIL, PASSWORD, "senha errada comprida", token, "$argon2"):
        assert secret not in logged

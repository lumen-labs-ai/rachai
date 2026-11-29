"""Limites de tamanho do corpo e do texto bruto (docs/api.md, "Limites de tamanho")."""

import asyncio
import http.client
import json
import socket
import threading
import time
from collections.abc import Iterator
from types import SimpleNamespace

import pytest
import uvicorn
from fastapi.testclient import TestClient
from pydantic_core import PydanticCustomError

from app.limits import MAX_BODY_BYTES, BodySizeLimitMiddleware
from app.main import app
from app.schemas import names
from tests.helpers import add_participants, assert_error, assert_field_errors

WEB_ORIGIN = "http://localhost:5173"
JSON = {"Content-Type": "application/json"}
UNKNOWN_ID = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"
FIVE_MB = 5 * 1024 * 1024


def sized_body(size: int, name: str = "Ana") -> bytes:
    """JSON válido com exatamente `size` bytes, completado com espaços fora do texto."""
    start = json.dumps({"name": name})[:-1].encode()
    return start + b" " * (size - len(start) - 1) + b"}"


def test_the_limit_is_64_kib() -> None:
    assert MAX_BODY_BYTES == 65_536
    assert len(sized_body(65_536)) == 65_536


# Corpo, pela aplicação


def test_accepts_body_at_the_limit(client: TestClient) -> None:
    response = client.post("/groups", content=sized_body(65_536), headers=JSON)

    assert response.status_code == 201
    assert response.json()["name"] == "Ana"


def test_refuses_body_above_the_limit(client: TestClient) -> None:
    response = client.post(
        "/groups", content=sized_body(65_537), headers={**JSON, "Origin": WEB_ORIGIN}
    )

    assert_error(response, 413, "payload_too_large")
    assert response.json()["error"]["message"] == "A requisição é grande demais."
    # A tela precisa conseguir ler o erro.
    assert response.headers["access-control-allow-origin"] == WEB_ORIGIN
    assert response.headers["connection"] == "close"
    assert client.get("/groups").json() == {"items": []}


def test_refuses_a_5_mb_name(client: TestClient) -> None:
    response = client.post("/groups", json={"name": "a" * FIVE_MB})

    assert_error(response, 413, "payload_too_large")


@pytest.mark.parametrize(
    ("method", "path", "content_type"),
    [
        ("POST", "/groups", "text/plain"),
        ("POST", "/nada", "application/json"),  # antes do 404 de rota
        ("DELETE", "/health", "application/json"),  # antes do 405
        ("GET", "/groups", "application/json"),
        ("POST", f"/groups/{UNKNOWN_ID}/participants", "application/json"),  # antes do 404
        ("POST", "/groups/abc/expenses", "application/json"),  # antes do 400
        ("PUT", f"/groups/{UNKNOWN_ID}/expenses/{UNKNOWN_ID}", "application/json"),
        ("DELETE", f"/groups/{UNKNOWN_ID}/expenses/{UNKNOWN_ID}", "application/json"),
    ],
)
def test_size_is_checked_before_everything_else(method: str, path: str, content_type: str) -> None:
    response = TestClient(app).request(
        method, path, content=b"x" * 65_537, headers={"Content-Type": content_type}
    )

    assert_error(response, 413, "payload_too_large")


# O middleware, direto: o que ele lê e o que entrega


def run_middleware(chunks: Iterator[bytes | None], content_length: bytes | None = None):
    """Executa o middleware com um corpo em partes. `None` é o cliente desistindo.

    Devolve as respostas enviadas, o corpo que chegou à aplicação e quantas partes foram lidas.
    """
    sent: list[dict] = []
    received: list[dict] = []
    reads = 0
    pending = next(chunks, b"")

    async def receive() -> dict:
        nonlocal reads, pending
        reads += 1
        current, pending = pending, next(chunks, ...)
        if current is None or current is ...:
            return {"type": "http.disconnect"}
        return {"type": "http.request", "body": current, "more_body": pending is not ...}

    async def send(message: dict) -> None:
        sent.append(message)

    async def inner(scope, receive, send) -> None:
        received.append(await receive())
        received.append(await receive())

    headers = [] if content_length is None else [(b"content-length", content_length)]
    scope = {"type": "http", "method": "POST", "path": "/", "headers": headers}
    asyncio.run(BodySizeLimitMiddleware(inner)(scope, receive, send))
    return sent, received, reads


@pytest.mark.parametrize("length", [b"65537", b"0065537", str(FIVE_MB).encode(), b"9" * 5000])
def test_declared_length_above_the_limit_is_refused_without_reading(length: bytes) -> None:
    sent, received, reads = run_middleware(iter([b"x"]), length)

    assert sent[0]["status"] == 413
    assert (received, reads) == ([], 0)


def test_stops_reading_an_endless_body() -> None:
    def endless() -> Iterator[bytes]:
        while True:
            yield b"x" * 1000

    sent, received, reads = run_middleware(endless())

    assert sent[0]["status"] == 413
    assert received == []
    assert reads == 66  # a primeira parte que passa de 65.536 bytes


@pytest.mark.parametrize("length", [None, b"65536"])
def test_delivers_an_accepted_body_whole(length: bytes | None) -> None:
    chunks = [b"a" * 60_000, b"", b"b" * 5_536]

    sent, received, _ = run_middleware(iter(chunks), length)

    assert sent == []
    assert received[0] == {"type": "http.request", "body": b"".join(chunks), "more_body": False}
    assert received[1] == {"type": "http.disconnect"}  # depois disso, vem do servidor


def test_counts_the_sum_of_the_parts() -> None:
    sent, received, _ = run_middleware(iter([b"a" * 65_536, b"b"]))

    assert sent[0]["status"] == 413
    assert received == []


def test_ignores_a_client_that_gives_up() -> None:
    sent, received, _ = run_middleware(iter([b"abc", None]))

    assert (sent, received) == ([], [])


# Com um servidor de verdade


@pytest.fixture(scope="module")
def server_port() -> Iterator[int]:
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning", lifespan="off")
    )
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not server.started:
        assert time.monotonic() < deadline, "o servidor de teste não subiu"
        time.sleep(0.01)
    yield server.servers[0].sockets[0].getsockname()[1]
    server.should_exit = True
    thread.join(timeout=10)


def health_seconds(port: int) -> float:
    started = time.perf_counter()
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        connection.request("GET", "/health")
        assert connection.getresponse().status == 200
    finally:
        connection.close()
    return time.perf_counter() - started


def read_all(connection: socket.socket) -> bytes:
    """Lê até o servidor fechar a conexão."""
    data = b""
    while part := connection.recv(4096):
        data += part
    return data


def start_request(port: int, headers: str) -> socket.socket:
    connection = socket.create_connection(("127.0.0.1", port), timeout=5)
    connection.sendall(
        f"POST /groups HTTP/1.1\r\nHost: localhost\r\n"
        f"Content-Type: application/json\r\n{headers}\r\n\r\n".encode()
    )
    return connection


def test_server_refuses_before_receiving_the_body(server_port: int) -> None:
    # Anuncia 5 MB e não envia nada do corpo.
    with start_request(server_port, f"Content-Length: {FIVE_MB}") as connection:
        response = read_all(connection)

    assert response.startswith(b"HTTP/1.1 413 ")
    assert b'"code":"payload_too_large"' in response


def test_server_stops_a_body_sent_in_parts(server_port: int) -> None:
    # Passa do limite e não encerra o envio.
    part = b"x" * 65_537
    with start_request(server_port, "Transfer-Encoding: chunked") as connection:
        connection.sendall(f"{len(part):x}\r\n".encode() + part + b"\r\n")
        response = read_all(connection)

    assert response.startswith(b"HTTP/1.1 413 ")


def test_health_answers_while_large_requests_are_in_progress(server_port: int) -> None:
    waiting = [start_request(server_port, "Transfer-Encoding: chunked") for _ in range(5)]
    try:
        for connection in waiting:  # 60.000 bytes cada, ainda sem terminar
            connection.sendall(b"ea60\r\n" + b"x" * 60_000 + b"\r\n")
        assert health_seconds(server_port) < 1
    finally:
        for connection in waiting:
            connection.close()
    with start_request(server_port, f"Content-Length: {FIVE_MB}") as connection:
        assert health_seconds(server_port) < 1
        assert read_all(connection).startswith(b"HTTP/1.1 413 ")


# Texto bruto


def post_name(client: TestClient, group_id: str, route: str, text: object):
    """Envia `text` no campo de texto de cada rota que o tem."""
    if route == "group":
        return client.post("/groups", json={"name": text}), "name"
    if route == "participant":
        return client.post(f"/groups/{group_id}/participants", json={"name": text}), "name"
    (person,) = add_participants(client, group_id, "Pagadora")
    body = {"description": "Antes", "amount_cents": 1, "paid_by_id": person}
    base = f"/groups/{group_id}/expenses"
    if route == "expense":
        return client.post(base, json={**body, "description": text}), "description"
    expense = client.post(base, json=body).json()
    edit = {**body, "description": text, "version": 1}
    return client.put(f"{base}/{expense['id']}", json=edit), "description"


ROUTES = ["group", "participant", "expense", "edit"]
# A mensagem de `too_long` de cada rota, com o limite do campo.
TOO_LONG_MESSAGES = {
    "group": "O nome pode ter no máximo 80 caracteres.",
    "participant": "O nome pode ter no máximo 50 caracteres.",
    "expense": "A descrição pode ter no máximo 100 caracteres.",
    "edit": "A descrição pode ter no máximo 100 caracteres.",
}


@pytest.mark.parametrize("route", ROUTES)
def test_accepts_1000_raw_characters(client: TestClient, group_id: str, route: str) -> None:
    response, field = post_name(client, group_id, route, "Ana" + " " * 997)

    assert response.status_code in (200, 201), response.text
    assert response.json()[field] == "Ana"


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize(
    "text",
    [
        "Ana" + " " * 998,
        " " * 1001,  # antes de ficar vazio
        "\u200b" * 1001,  # antes dos caracteres não permitidos
        "a\u0303" * 501,  # 1.002 brutos, que o NFC reduziria a 501
        "\U0001f389" * 1001,
    ],
    ids=["espacos_no_fim", "so_espacos", "invisiveis", "antes_do_nfc", "emojis"],
)
def test_refuses_1001_raw_characters(
    client: TestClient, group_id: str, route: str, text: str
) -> None:
    response, field = post_name(client, group_id, route, text)

    assert_field_errors(response, {field: "too_long"})
    message = response.json()["error"]["fields"][0]["message"]
    assert message == TOO_LONG_MESSAGES[route]


@pytest.mark.parametrize("route", ROUTES)
@pytest.mark.parametrize("size", [101, 1000, 1001])
def test_too_long_message_is_the_same_below_and_above_the_raw_limit(
    client: TestClient, group_id: str, route: str, size: int
) -> None:
    # Quem cola um texto longo e encurta continua vendo o mesmo número.
    response, field = post_name(client, group_id, route, "a" * size)

    assert_field_errors(response, {field: "too_long"})
    assert response.json()["error"]["fields"][0]["message"] == TOO_LONG_MESSAGES[route]


def test_raw_limit_is_checked_before_normalizing(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(*args: object) -> str:
        raise AssertionError("não deveria normalizar")

    # Troca só o que o módulo dos nomes enxerga: o pytest também usa o `unicodedata`.
    monkeypatch.setattr(names, "unicodedata", SimpleNamespace(normalize=fail))

    with pytest.raises(PydanticCustomError, match="no máximo 80 caracteres"):
        names.normalize_name("a" * 1001, 80)
    with pytest.raises(AssertionError, match="não deveria normalizar"):
        names.normalize_name("a" * 1000, 80)


def test_the_largest_normal_request_is_far_below_the_limit(
    client: TestClient, group_id: str
) -> None:
    people = add_participants(client, group_id, *[f"P{number}" for number in range(500)])
    body = {
        "description": "\U0001f389" * 100,
        "amount_cents": 100_000_000,
        "paid_by_id": people[0],
        "split_between_ids": people,
    }

    response = client.post(f"/groups/{group_id}/expenses", json=body)

    assert len(response.request.content) < 25_000
    assert response.status_code == 201

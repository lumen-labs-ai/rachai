"""Limites de tentativas, com relógio controlado (docs/api.md, "Limite de tentativas")."""

from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from app.errors import TooManyAttemptsError
from app.services import accounts
from app.services.rate_limit import RateLimiter, Rule, limiter
from tests.helpers import (
    EMAIL,
    PASSWORD,
    add_participants,
    assert_error,
    assert_field_errors,
    new_client,
    register,
)

WRONG = "senha errada mas comprida"
OTHER_IP = ("10.0.0.2", 50000)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch):
    """`clock.now` é a hora, em segundos, que o limite de tentativas enxerga."""

    class Clock:
        now = 1000.0

    monkeypatch.setattr(limiter, "clock", lambda: Clock.now)
    return Clock


def login(client: TestClient, email: str = EMAIL, password: str = WRONG):
    return client.post("/auth/login", json={"email": email, "password": password})


def statuses(client: TestClient, count: int, **credentials: str) -> list[int]:
    return [login(client, **credentials).status_code for _ in range(count)]


def assert_limited(response, retry_after: int) -> None:
    assert_error(response, 429, "too_many_attempts")
    assert response.json()["error"]["message"] == "Muitas tentativas. Aguarde e tente de novo."
    assert response.headers["retry-after"] == str(retry_after)
    assert "set-cookie" not in response.headers


@pytest.fixture
def account(clean_database) -> None:
    register(new_client())
    limiter.clear()


# Login: e-mail e IP


def test_5_failures_for_the_same_email_and_ip(
    anonymous: TestClient, account: None, clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert statuses(anonymous, 5) == [401] * 5
    clock.now += 100

    def fail(*args: object) -> bool:
        raise AssertionError("acima do limite, a senha não pode ser conferida")

    monkeypatch.setattr(accounts, "verify_password", fail)

    assert_limited(login(anonymous), 800)
    assert_limited(login(anonymous, password=PASSWORD), 800)  # mesmo com a senha certa


def test_counts_the_cleaned_email_even_without_an_account(
    anonymous: TestClient, clean_database, clock
) -> None:
    variants = [" Ninguem@Exemplo.com", "NINGUEM@exemplo.com "]

    for number in range(5):
        assert login(anonymous, email=variants[number % 2]).status_code == 401

    assert_limited(login(anonymous, email="ninguem@exemplo.com"), 900)


def test_other_email_and_other_ip_are_not_blocked(
    anonymous: TestClient, account: None, clock
) -> None:
    statuses(anonymous, 5)

    assert login(anonymous, email="bia@exemplo.com").status_code == 401
    assert login(new_client(client=OTHER_IP), password=PASSWORD).status_code == 200


def test_ignores_x_forwarded_for(anonymous: TestClient, account: None, clock) -> None:
    for number in range(5):
        anonymous.headers["X-Forwarded-For"] = f"10.1.0.{number}"
        assert login(anonymous).status_code == 401
    anonymous.headers["X-Forwarded-For"] = "10.1.0.99"

    assert_limited(login(anonymous), 900)


def test_the_window_slides(anonymous: TestClient, account: None, clock) -> None:
    start = clock.now
    for offset in (0, 100, 200, 300, 400):
        clock.now = start + offset
        assert login(anonymous).status_code == 401

    clock.now = start + 899
    assert_limited(login(anonymous), 1)
    clock.now = start + 899.5
    assert_limited(login(anonymous), 1)  # arredonda para cima
    clock.now = start + 900
    assert login(anonymous).status_code == 401  # saiu a primeira
    assert_limited(login(anonymous), 100)  # a próxima sai aos 1000


def test_refused_attempts_do_not_count(anonymous: TestClient, account: None, clock) -> None:
    statuses(anonymous, 5)
    clock.now += 600
    assert statuses(anonymous, 30) == [429] * 30

    clock.now += 300

    assert login(anonymous, password=PASSWORD).status_code == 200


def test_a_correct_login_resets_the_email_and_ip(
    anonymous: TestClient, account: None, clock
) -> None:
    statuses(anonymous, 4)
    assert login(anonymous, password=PASSWORD).status_code == 200

    assert statuses(anonymous, 5) == [401] * 5
    assert login(anonymous).status_code == 429


def test_invalid_requests_do_not_count(anonymous: TestClient, account: None, clock) -> None:
    for _ in range(20):
        assert_field_errors(
            anonymous.post("/auth/login", json={}),
            {
                "email": "required",
                "password": "required",
            },
        )

    assert statuses(anonymous, 5) == [401] * 5


def test_an_api_failure_does_not_count(
    anonymous: TestClient, account: None, clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    def fail(*args: object, **kwargs: object) -> None:
        raise RuntimeError("falha")

    with monkeypatch.context() as patch:
        patch.setattr(accounts, "find_user_by_email", fail)
        assert statuses(anonymous, 60) == [500] * 60

    assert login(anonymous, password=PASSWORD).status_code == 200


# Login: IP


def test_50_failures_from_the_same_ip(anonymous: TestClient, account: None, clock) -> None:
    for number in range(50):
        assert login(anonymous, email=f"p{number}@exemplo.com").status_code == 401
    clock.now += 60

    assert_limited(login(anonymous, email="outra@exemplo.com"), 840)
    assert_limited(login(anonymous, password=PASSWORD), 840)
    assert login(new_client(client=OTHER_IP), password=PASSWORD).status_code == 200
    clock.now += 840
    assert login(anonymous, password=PASSWORD).status_code == 200


def test_correct_logins_do_not_count_for_the_ip(
    anonymous: TestClient, account: None, clock
) -> None:
    for number in range(49):
        login(anonymous, email=f"p{number}@exemplo.com")
        if number % 10 == 0:
            assert login(anonymous, password=PASSWORD).status_code == 200

    assert login(anonymous, email="mais-uma@exemplo.com").status_code == 401
    assert login(anonymous, email="agora-nao@exemplo.com").status_code == 429


def test_simultaneous_failures_do_not_pass_the_limit(account: None, clock) -> None:
    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(pool.map(lambda _: login(new_client()).status_code, range(30)))

    assert sorted(results) == [401] * 5 + [429] * 25


# Cadastro


def sign_up(client: TestClient, email: str):
    return client.post("/auth/register", json={"email": email, "password": PASSWORD})


def test_20_registrations_per_hour_per_ip(anonymous: TestClient, clean_database, clock) -> None:
    for number in range(19):
        assert sign_up(anonymous, f"p{number}@exemplo.com").status_code == 201
    assert sign_up(anonymous, "p0@exemplo.com").status_code == 409  # também conta
    clock.now += 600

    assert_limited(sign_up(anonymous, "nova@exemplo.com"), 3000)
    assert sign_up(new_client(client=OTHER_IP), "outra@exemplo.com").status_code == 201
    clock.now += 3000
    assert sign_up(anonymous, "nova@exemplo.com").status_code == 201


def test_invalid_registrations_do_not_count(anonymous: TestClient, clean_database, clock) -> None:
    for _ in range(40):
        assert sign_up(anonymous, "sem-arroba").status_code == 400

    assert sign_up(anonymous, "nova@exemplo.com").status_code == 201


def test_simultaneous_registrations_do_not_pass_the_limit(clean_database, clock) -> None:
    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(
            pool.map(
                lambda number: sign_up(new_client(), f"p{number}@exemplo.com").status_code,
                range(30),
            )
        )

    assert sorted(results) == [201] * 20 + [429] * 10


# Adicionar membro


def add_member(client: TestClient, group_id: str, email: str):
    return client.post(f"/groups/{group_id}/members", json={"email": email})


def test_30_member_additions_per_hour_per_account(
    client: TestClient, sign_up, group_id: str, clock
) -> None:
    sign_up("bia@exemplo.com")
    second_group = client.post("/groups", json={"name": "Outro"}).json()["id"]
    # Tudo conta: sucesso, repetido e e-mail sem conta, em qualquer grupo do dono.
    assert add_member(client, group_id, "bia@exemplo.com").status_code == 201
    assert add_member(client, group_id, "bia@exemplo.com").status_code == 409
    for number in range(28):
        target = group_id if number % 2 else second_group
        assert add_member(client, target, f"p{number}@exemplo.com").status_code == 404
    clock.now += 1200

    assert_limited(add_member(client, second_group, "bia@exemplo.com"), 2400)
    clock.now += 2400
    assert add_member(client, second_group, "bia@exemplo.com").status_code == 201


def test_member_limit_belongs_to_the_account(client: TestClient, sign_up, clock) -> None:
    other = sign_up("bia@exemplo.com")
    mine = client.post("/groups", json={"name": "Meu"}).json()["id"]
    theirs = other.post("/groups", json={"name": "Da Bia"}).json()["id"]
    for number in range(30):
        add_member(client, mine, f"p{number}@exemplo.com")

    assert add_member(client, mine, "x@exemplo.com").status_code == 429
    assert add_member(other, theirs, "x@exemplo.com").status_code == 404


def test_member_limit_comes_after_access_role_and_format(
    client: TestClient, sign_up, group_id: str, clock
) -> None:
    member = sign_up("bia@exemplo.com")
    outsider = sign_up("caio@exemplo.com")
    add_member(client, group_id, "bia@exemplo.com")
    for number in range(29):
        add_member(client, group_id, f"p{number}@exemplo.com")

    assert add_member(client, group_id, "x@exemplo.com").status_code == 429
    assert add_member(client, group_id, "invalido").status_code == 400
    assert_error(add_member(member, group_id, "x@exemplo.com"), 403, "owner_required")
    assert_error(add_member(outsider, group_id, "x@exemplo.com"), 404, "group_not_found")


def test_refused_member_additions_do_not_count(
    client: TestClient, sign_up, group_id: str, clock
) -> None:
    for _ in range(40):  # formato inválido e grupo que não existe não contam
        add_member(client, group_id, "invalido")
        add_member(client, "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10", "x@exemplo.com")
    add_participants(client, group_id, "Ana")

    assert add_member(client, group_id, "x@exemplo.com").status_code == 404


# A classe em si


def test_counts_nothing_when_any_key_is_full() -> None:
    clock = [0.0]
    counter = RateLimiter(clock=lambda: clock[0])
    narrow, wide = Rule(1, 60), Rule(3, 60)
    counter.count(("a", narrow), ("b", wide))

    with pytest.raises(TooManyAttemptsError) as error:
        counter.count(("a", narrow), ("b", wide))
    counter.count(("b", wide))
    counter.count(("b", wide))

    assert error.value.retry_after == 60
    with pytest.raises(TooManyAttemptsError):
        counter.count(("b", wide))


def test_waits_for_the_longest_of_the_full_keys() -> None:
    clock = [0.0]
    counter = RateLimiter(clock=lambda: clock[0])
    counter.count(("short", Rule(1, 10)), ("long", Rule(1, 100)))

    with pytest.raises(TooManyAttemptsError) as error:
        counter.count(("short", Rule(1, 10)), ("long", Rule(1, 100)))

    assert error.value.retry_after == 100


def test_forgets_idle_keys() -> None:
    clock = [0.0]
    counter = RateLimiter(clock=lambda: clock[0])
    for number in range(1000):
        counter.count((("login-ip", number), Rule(5, 900)))
    clock[0] = 3600

    counter.count(("outra", Rule(5, 900)))

    assert list(counter._attempts) == ["outra"]

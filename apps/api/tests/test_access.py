"""Acesso por grupo, com três contas: duas no grupo e uma de fora (ADR 0009)."""

from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.helpers import add_participants, assert_error, assert_field_errors, new_client

UNKNOWN_ID = "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10"
PUBLIC = {
    ("get", "/health"),
    ("post", "/auth/register"),
    ("post", "/auth/login"),
    ("post", "/auth/logout"),
}


@dataclass
class World:
    owner: TestClient
    member: TestClient
    outsider: TestClient
    group: str
    member_id: str
    owner_id: str
    participant: str
    unused: str
    receiver: str
    payment: str
    expense: dict

    def snapshot(self) -> list:
        base = f"/groups/{self.group}"
        return [
            self.owner.get("/groups").json(),
            *(
                self.owner.get(f"{base}/{part}").json()
                for part in ("members", "participants", "expenses", "balances", "payments")
            ),
        ]


@pytest.fixture
def world(client: TestClient, sign_up, group_id: str) -> World:
    member = sign_up("bia@exemplo.com")
    outsider = sign_up("caio@exemplo.com")
    added = client.post(f"/groups/{group_id}/members", json={"email": "bia@exemplo.com"})
    assert added.status_code == 201
    participant, receiver, unused = add_participants(client, group_id, "Ana", "Bia", "Livre")
    body = {
        "description": "Mercado",
        "amount_cents": 100,
        "paid_by_id": receiver,
        "split_between_ids": [participant],
    }
    expense = client.post(f"/groups/{group_id}/expenses", json=body).json()
    paid = client.post(
        f"/groups/{group_id}/payments",
        json={"from_participant_id": participant, "to_participant_id": receiver, "amount_cents": 1},
    )
    assert paid.status_code == 201
    return World(
        owner=client,
        member=member,
        outsider=outsider,
        group=group_id,
        member_id=added.json()["user_id"],
        owner_id=client.get("/auth/me").json()["id"],
        participant=participant,
        unused=unused,
        receiver=receiver,
        payment=paid.json()["id"],
        expense=expense,
    )


def group_requests(world: World, group: str) -> dict[tuple[str, str], dict]:
    """Uma requisição válida para cada rota abaixo de um grupo, pela descrição da rota."""
    expense = {"description": "Nova", "amount_cents": 1, "paid_by_id": world.participant}
    base = "/groups/{group_id}"
    one_expense = base + "/expenses/{expense_id}"
    payment = {
        "from_participant_id": world.participant,
        "to_participant_id": world.receiver,
        "amount_cents": 1,
    }
    one_participant = base + "/participants/{participant_id}"
    return {
        ("put", base): {"json": {"name": "Invadido"}},
        ("delete", base): {},
        ("put", one_participant): {"json": {"name": "Invadido"}},
        ("delete", one_participant): {},
        ("get", base + "/payments"): {},
        ("post", base + "/payments"): {"json": payment},
        ("post", base + "/payments/{payment_id}/cancel"): {},
        ("get", base + "/members"): {},
        ("post", base + "/members"): {"json": {"email": "caio@exemplo.com"}},
        ("delete", base + "/members/{user_id}"): {"user_id": world.member_id},
        ("get", base + "/participants"): {},
        ("post", base + "/participants"): {"json": {"name": "Invasor"}},
        ("get", base + "/expenses"): {},
        ("post", base + "/expenses"): {"json": expense},
        ("put", one_expense): {"json": {**expense, "version": 1}},
        ("delete", one_expense): {"params": {"version": 1}},
        ("get", base + "/balances"): {},
    }


def send(client: TestClient, world: World, group: str, route: tuple[str, str], options: dict):
    method, template = route
    options = dict(options)
    path = template.format(
        group_id=group,
        expense_id=world.expense["id"],
        user_id=options.pop("user_id", world.member_id),
        participant_id=world.unused,
        payment_id=world.payment,
    )
    return client.request(method.upper(), path, **options)


def api_routes() -> set[tuple[str, str]]:
    return {
        (method, path)
        for path, operations in app.openapi()["paths"].items()
        for method in operations
    }


def test_the_table_covers_every_group_route(world: World) -> None:
    # Uma rota nova abaixo de um grupo precisa entrar na tabela e, com isso, nos testes.
    below_a_group = {route for route in api_routes() if "{group_id}" in route[1]}

    assert set(group_requests(world, world.group)) == below_a_group


def test_outsider_gets_404_on_every_group_route(world: World) -> None:
    before = world.snapshot()

    for route, options in group_requests(world, world.group).items():
        denied = send(world.outsider, world, world.group, route, options)
        missing = send(world.outsider, world, UNKNOWN_ID, route, options)

        assert_error(denied, 404, "group_not_found")
        # Grupo sem acesso e grupo que não existe são indistinguíveis.
        assert denied.json() == missing.json(), route

    assert world.snapshot() == before


def test_outsider_does_not_see_the_group_in_the_list(world: World) -> None:
    assert world.outsider.get("/groups").json() == {"items": []}


def test_each_account_lists_only_its_groups_with_its_role(world: World) -> None:
    mine = world.outsider.post("/groups", json={"name": "Do Caio"}).json()
    theirs = world.member.post("/groups", json={"name": "Da Bia"}).json()

    owner_list = world.owner.get("/groups").json()["items"]
    member_list = world.member.get("/groups").json()["items"]

    assert [(g["id"], g["role"]) for g in owner_list] == [(world.group, "owner")]
    assert [(g["id"], g["role"]) for g in member_list] == [
        (theirs["id"], "owner"),
        (world.group, "member"),
    ]
    assert world.outsider.get("/groups").json() == {"items": [mine]}


def test_an_account_of_one_group_cannot_reach_another_through_its_own(world: World) -> None:
    mine = world.outsider.post("/groups", json={"name": "Do Caio"}).json()["id"]
    address = f"/groups/{mine}/expenses/{world.expense['id']}"

    deleted = world.outsider.delete(address, params={"version": 1})
    paid = world.outsider.post(
        f"/groups/{mine}/expenses",
        json={"description": "x", "amount_cents": 1, "paid_by_id": world.participant},
    )

    assert_error(deleted, 404, "expense_not_found")
    assert_field_errors(paid, {"paid_by_id": "not_in_group"})
    assert world.owner.get(f"/groups/{world.group}/expenses").json()["items"] == [world.expense]


@pytest.mark.parametrize("role", ["owner", "member"])
def test_owner_and_member_can_use_the_group(world: World, role: str) -> None:
    client = getattr(world, role)
    base = f"/groups/{world.group}"
    body = {"description": "Nova", "amount_cents": 10, "paid_by_id": world.participant}

    for part in ("members", "participants", "expenses", "balances", "payments"):
        assert client.get(f"{base}/{part}").status_code == 200, part
    payment = {
        "from_participant_id": world.participant,
        "to_participant_id": world.receiver,
        "amount_cents": 1,
    }
    registered = client.post(f"{base}/payments", json=payment)
    assert registered.status_code == 201
    undone = client.post(f"{base}/payments/{registered.json()['id']}/cancel")
    assert undone.status_code == 200
    assert client.post(f"{base}/participants", json={"name": "Duda"}).status_code == 201
    created = client.post(f"{base}/expenses", json=body)
    assert created.status_code == 201
    address = f"{base}/expenses/{created.json()['id']}"
    assert client.put(address, json={**body, "version": 1}).status_code == 200
    assert client.delete(address, params={"version": 2}).status_code == 204


def test_member_cannot_manage_members(world: World) -> None:
    base = f"/groups/{world.group}/members"
    before = world.snapshot()

    added = world.member.post(base, json={"email": "caio@exemplo.com"})
    removed = world.member.delete(f"{base}/{world.owner_id}")

    assert_error(added, 403, "owner_required")
    assert added.json()["error"]["message"] == "Só o dono do grupo pode fazer isso."
    assert_error(removed, 403, "owner_required")
    assert world.snapshot() == before


OWNER_ONLY = {
    ("put", "/groups/{group_id}"),
    ("delete", "/groups/{group_id}"),
    ("put", "/groups/{group_id}/participants/{participant_id}"),
    ("delete", "/groups/{group_id}/participants/{participant_id}"),
    ("post", "/groups/{group_id}/members"),
}


@pytest.mark.parametrize("route", sorted(OWNER_ONLY))
def test_owner_only_routes_refuse_members(world: World, route: tuple[str, str]) -> None:
    before = world.snapshot()
    options = group_requests(world, world.group)[route]

    response = send(world.member, world, world.group, route, options)

    assert_error(response, 403, "owner_required")
    assert world.snapshot() == before


def test_a_deleted_group_answers_404_on_every_route_to_everyone(world: World) -> None:
    assert world.owner.delete(f"/groups/{world.group}").status_code == 204

    for browser in (world.owner, world.member, world.outsider):
        assert browser.get("/groups").json() == {"items": []}
        for route, options in group_requests(world, world.group).items():
            response = send(browser, world, world.group, route, options)
            assert_error(response, 404, "group_not_found")


def test_a_removed_member_loses_access_at_once(world: World) -> None:
    removed = world.owner.delete(f"/groups/{world.group}/members/{world.member_id}")
    assert removed.status_code == 204

    for route, options in group_requests(world, world.group).items():
        response = send(world.member, world, world.group, route, options)
        assert_error(response, 404, "group_not_found")
    assert world.member.get("/groups").json() == {"items": []}


# Sem sessão


def protected_routes() -> list[tuple[str, str]]:
    return sorted(api_routes() - PUBLIC)


@pytest.mark.parametrize(("method", "template"), protected_routes())
def test_every_other_route_needs_a_session(world: World, method: str, template: str) -> None:
    path = template.format(
        group_id=world.group,
        expense_id=world.expense["id"],
        user_id=world.member_id,
        participant_id=world.unused,
        payment_id=world.payment,
    )
    before = world.snapshot()

    response = new_client().request(method.upper(), path)

    assert_error(response, 401, "not_authenticated")
    assert world.snapshot() == before


def test_the_public_routes_are_the_documented_ones() -> None:
    assert PUBLIC <= api_routes()
    assert len(protected_routes()) == 20


@pytest.mark.parametrize(
    ("method", "path", "body"),
    [
        ("POST", "/groups", {"name": ""}),
        ("POST", "/groups", "texto"),
        ("GET", "/groups/abc/participants", None),
        ("POST", "/groups/abc/members", {}),
        ("DELETE", f"/groups/{UNKNOWN_ID}/expenses/abc", None),
        ("PUT", f"/groups/{UNKNOWN_ID}/expenses/{UNKNOWN_ID}", {"version": "x"}),
    ],
)
def test_session_comes_before_format(method: str, path: str, body: object) -> None:
    response = new_client().request(method, path, json=body)

    assert_error(response, 401, "not_authenticated")


# Ordem de verificação com sessão: formato, acesso, papel, item, grupo e conflito.


def test_format_comes_before_access(world: World) -> None:
    base = f"/groups/{world.group}"

    name = world.outsider.post(f"{base}/participants", json={"name": ""})
    email = world.outsider.post(f"{base}/members", json={"email": "x"})
    version = world.outsider.delete(f"{base}/expenses/{world.expense['id']}")
    user = world.outsider.delete(f"{base}/members/abc")

    assert_field_errors(name, {"name": "required"})
    assert_field_errors(email, {"email": "invalid_format"})
    assert_field_errors(version, {"version": "required"})
    assert_field_errors(user, {"user_id": "invalid_format"})


def test_access_comes_before_membership_of_participants_and_conflicts(world: World) -> None:
    base = f"/groups/{world.group}"
    body = {"description": "x", "amount_cents": 1, "paid_by_id": UNKNOWN_ID}

    responses = [
        world.outsider.post(f"{base}/expenses", json=body),
        world.outsider.post(f"{base}/participants", json={"name": "Ana"}),
        world.outsider.put(f"{base}/expenses/{world.expense['id']}", json={**body, "version": 9}),
    ]

    for response in responses:
        assert_error(response, 404, "group_not_found")

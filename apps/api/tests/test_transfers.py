"""A função das transferências, sem banco."""

import random
import uuid

import pytest

from app.services.transfers import Transfer, suggest_transfers

# Pessoas na ordem de inclusão. Os `id`s são decrescentes de propósito: o empate é resolvido
# pela posição, e não pelo `id`.
PEOPLE = {letter: uuid.UUID(int=100 - index) for index, letter in enumerate("ABCDE")}


@pytest.mark.parametrize(
    ("balances", "expected"),
    [
        # A tabela do contrato.
        ({"A": 0, "B": 0}, []),
        ({"A": 666, "B": -333, "C": -333}, ["B A 333", "C A 333"]),
        ({"A": 1000, "B": -400, "C": -600}, ["C A 600", "B A 400"]),
        ({"A": 500, "B": 500, "C": -500, "D": -500}, ["C A 500", "D B 500"]),
        ({"A": 700, "B": 300, "C": -500, "D": -500}, ["C A 500", "D B 300", "D A 200"]),
        (
            {"A": 600, "B": 400, "C": -400, "D": -300, "E": -300},
            ["C A 400", "D B 300", "E A 200", "E B 100"],
        ),
        # Bordas.
        ({}, []),
        ({"A": 0}, []),
        ({"A": 2000, "B": -1000, "C": -1000}, ["B A 1000", "C A 1000"]),
        ({"A": -1, "B": 1}, ["A B 1"]),
        ({"A": -5, "B": -5, "C": 5, "D": 5}, ["A C 5", "B D 5"]),
    ],
)
def test_follows_the_contract(balances: dict[str, int], expected: list[str]) -> None:
    result = suggest_transfers([(PEOPLE[name], value) for name, value in balances.items()])

    assert result == [
        Transfer(PEOPLE[debtor], PEOPLE[creditor], int(amount))
        for debtor, creditor, amount in (line.split() for line in expected)
    ]


def _reference(balances: list[tuple[uuid.UUID, int]]) -> list[Transfer]:
    """A regra do contrato escrita ao pé da letra, sem fila de prioridade."""
    current = [value for _, value in balances]
    result = []
    while any(value < 0 for value in current):
        debtor = current.index(min(current))  # `index` devolve quem entrou antes
        creditor = current.index(max(current))
        amount = min(-current[debtor], current[creditor])
        current[debtor] += amount
        current[creditor] -= amount
        result.append(Transfer(balances[debtor][0], balances[creditor][0], amount))
    return result


@pytest.mark.parametrize("count", range(1, 11))
def test_settles_every_balance_with_at_most_k_minus_1_transfers(count: int) -> None:
    random_source = random.Random(count)
    for _ in range(500):
        # Poucos valores possíveis, para haver muitos empates.
        values = [random_source.randint(-4, 4) * 100 for _ in range(count - 1)]
        values.append(-sum(values))
        balances = [(uuid.UUID(int=random_source.getrandbits(128)), value) for value in values]

        transfers = suggest_transfers(balances)

        assert transfers == _reference(balances) == suggest_transfers(balances)
        left = dict(balances)
        for transfer in transfers:
            assert type(transfer.amount_cents) is int and transfer.amount_cents >= 1
            left[transfer.from_participant_id] += transfer.amount_cents
            left[transfer.to_participant_id] -= transfer.amount_cents
        assert set(left.values()) <= {0}
        payers = {transfer.from_participant_id for transfer in transfers}
        receivers = {transfer.to_participant_id for transfer in transfers}
        assert not payers & receivers
        involved = sum(1 for value in values if value)
        assert len(transfers) <= max(involved - 1, 0)


def test_refuses_balances_that_do_not_add_up_to_zero() -> None:
    with pytest.raises(ValueError):
        suggest_transfers([(PEOPLE["A"], 1), (PEOPLE["B"], -2)])

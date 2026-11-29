"""Transferências que zeram os saldos (docs/api.md, "Transferências sugeridas"; ADR 0005).

Sem banco nem HTTP.
"""

import heapq
import uuid
from collections.abc import Sequence
from dataclasses import dataclass


@dataclass(frozen=True)
class Transfer:
    from_participant_id: uuid.UUID
    to_participant_id: uuid.UUID
    amount_cents: int


def suggest_transfers(balances: Sequence[tuple[uuid.UUID, int]]) -> list[Transfer]:
    """Quem tem mais a pagar transfere para quem tem mais a receber, até ninguém dever.

    `balances` traz `(participante, saldo em centavos)` **na ordem de inclusão no grupo**,
    que resolve os empates. Saldo positivo recebe, negativo deve, e a soma precisa ser zero.
    """
    if sum(balance for _, balance in balances) != 0:
        raise ValueError("A soma dos saldos precisa ser zero.")

    # Filas de prioridade: primeiro o maior valor; em empate, quem entrou antes.
    debtors = [
        (balance, position, person)
        for position, (person, balance) in enumerate(balances)
        if balance < 0
    ]
    creditors = [
        (-balance, position, person)
        for position, (person, balance) in enumerate(balances)
        if balance > 0
    ]
    heapq.heapify(debtors)
    heapq.heapify(creditors)

    transfers = []
    while debtors:
        # Nas duas filas o valor é negativo: o menor número é o maior valor.
        debt, debtor_position, debtor = heapq.heappop(debtors)
        credit, creditor_position, creditor = heapq.heappop(creditors)
        amount = min(-debt, -credit)
        transfers.append(Transfer(debtor, creditor, amount))
        if debt + amount < 0:
            heapq.heappush(debtors, (debt + amount, debtor_position, debtor))
        if credit + amount < 0:
            heapq.heappush(creditors, (credit + amount, creditor_position, creditor))
    return transfers

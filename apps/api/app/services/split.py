"""Divisão em partes iguais (docs/api.md, "Divisão"; ADRs 0001 e 0004). Sem banco nem HTTP."""


def split_evenly(total_cents: int, people: int) -> list[int]:
    """Divide `total_cents` entre `people` pessoas, só com inteiros.

    Os centavos que sobram vão, um para cada, às primeiras posições. Quem chama informa as
    pessoas na ordem de inclusão no grupo. A soma das partes é sempre igual ao total.
    """
    if total_cents < 0 or people < 1:
        raise ValueError("A divisão precisa de um total não negativo e ao menos uma pessoa.")
    base, remainder = divmod(total_cents, people)
    return [base + 1 if position < remainder else base for position in range(people)]

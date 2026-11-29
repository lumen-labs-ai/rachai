# ADR 0005: Saldos calculados na leitura e transferências determinísticas

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

O grupo precisa ver quanto cada pessoa tem a receber ou a pagar e "quem deve quanto a
quem", em centavos, com poucas transferências e sempre com o mesmo resultado. As despesas
podem ser editadas e excluídas.

## Decisão

- O saldo é **calculado na leitura**: o que a pessoa pagou menos a soma das partes dela.
  Nada de saldo gravado nem cache.
- A leitura usa um único retrato do banco (transação `REPEATABLE READ`).
- As somas são feitas no PostgreSQL, em um número fixo de
  [consultas](../api.md#consultas-ao-banco), qualquer que seja o número de despesas.
- As transferências seguem uma regra gulosa: o maior devedor paga ao maior credor o menor
  dos dois valores, até zerar; empates pela ordem de inclusão no grupo.
- A API devolve saldos e transferências na mesma resposta. O cálculo das transferências é
  uma função sem banco nem HTTP.

## Consequências

- Não há saldo desatualizado nem rotina para recalcular depois de editar ou excluir.
- A soma dos saldos é zero porque a soma das partes de cada despesa é o total dela
  ([ADR 0004](0004-despesas-e-divisao.md)).
- Há no máximo `k - 1` transferências para `k` pessoas com saldo diferente de zero, mas não
  necessariamente o mínimo: achar o mínimo exige testar combinações, o que cresce rápido
  demais com o grupo e não compensa aqui.
- O número de consultas não cresce, mas o trabalho do banco para somar cresce com o número
  de despesas. Se pesar, a decisão é revista com medições.
- Uma pessoa pode ser orientada a pagar a alguém com quem não dividiu nenhuma despesa.

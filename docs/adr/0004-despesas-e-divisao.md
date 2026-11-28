# ADR 0004: Despesas com partes gravadas e divisão determinística

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

Um grupo lança despesas pagas por uma pessoa e divididas em partes iguais. Valores são
inteiros em centavos ([ADR 0001](0001-dinheiro-em-centavos.md)), então nem toda divisão é
exata, e a mesma despesa precisa mostrar sempre as mesmas partes.

## Decisão

- A parte de cada pessoa é **calculada uma vez, na criação, e gravada** na tabela
  `expense_shares`. A leitura não recalcula.
- Cálculo: com `total` centavos e `n` pessoas, cada uma recebe `total // n`. Os
  `total % n` centavos restantes vão, um para cada, às primeiras pessoas da divisão na
  **ordem de inclusão no grupo** (`created_at` crescente; empate por `id`). A ordem em que
  a requisição lista as pessoas não importa.
- A soma das partes é sempre igual ao total.
- Sem escolha explícita, dividem a despesa os participantes que o grupo tem no momento.
- Despesa e partes são salvas na mesma transação: ou tudo, ou nada.
- Que o pagador e as pessoas da divisão são do grupo é conferido pelo serviço, não por
  chave estrangeira composta.
- O cálculo fica em uma função sem banco nem HTTP, testada com casos de borda.

## Consequências

- Quem entrou primeiro no grupo paga o centavo a mais com mais frequência. A diferença é de
  no máximo um centavo por despesa, e a regra é fácil de explicar e testar.
- Quando o total é menor que o número de pessoas, algumas ficam com parte `0`.
- Participante adicionado depois não altera despesas antigas.
- Partes gravadas permitem, no futuro, divisão desigual e cálculo de saldo sem mudar o que
  já foi lançado.
- Como o banco não confere o grupo do pagador e das partes nem a soma, toda escrita passa
  pelo serviço.
- As rotas de despesas são abertas, com a mesma limitação do
  [ADR 0003](0003-sem-login.md).

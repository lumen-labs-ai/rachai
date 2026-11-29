# ADR 0007: Limite de tamanho do corpo e dos textos

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

Um nome de alguns megabytes ocupa a API por segundos, porque o corpo é lido e o texto é
normalizado antes de o limite de caracteres ser conferido. Enquanto isso, nem
`GET /health` responde
([issue #12](https://github.com/lumen-labs-ai/rachai/issues/12)).

## Decisão

- Corpo de até 65.536 bytes em qualquer rota. Acima disso, `413` (`payload_too_large`)
  antes de ler, ou assim que a contagem passar do limite.
- `name` e `description` com até 1.000 caracteres brutos, conferidos antes de normalizar
  (`400`, `too_long`).
- A conferência do corpo fica na própria API, em um middleware. Sem proxy ou serviço novo.

## Consequências

- O custo de validar uma requisição passa a ter um teto.
- Um texto cujo resultado caberia no limite, mas com mais de 1.000 caracteres brutos, é
  recusado.
- Uma rota futura que precise de corpo maior, como envio de arquivo, vai exigir rever o
  limite.
- Isto não limita a quantidade de requisições; a restrição de uso local do
  [ADR 0003](0003-sem-login.md) continua.

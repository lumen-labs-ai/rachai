# Contrato da API

Fonte da verdade para rotas, payloads e erros. O contrato de uma funcionalidade é escrito
aqui antes da implementação.

| Rota | Situação |
| --- | --- |
| `GET /health` | implementada |
| [`POST /groups`](#post-groups) | implementada |
| [`GET /groups`](#get-groups) | implementada |
| [`POST /groups/{group_id}/participants`](#post-groupsgroup_idparticipants) | implementada |
| [`GET /groups/{group_id}/participants`](#get-groupsgroup_idparticipants) | implementada |
| [`POST /groups/{group_id}/expenses`](#post-groupsgroup_idexpenses) | contrato, ainda não implementada |
| [`GET /groups/{group_id}/expenses`](#get-groupsgroup_idexpenses) | contrato, ainda não implementada |

## Convenções

- Endereço local: `http://localhost:8000`. Sem prefixo de versão e sem barra no final.
- Corpo em JSON, com `Content-Type: application/json`. Campos em `snake_case`. Com outro
  tipo, ou sem o cabeçalho, o corpo não é lido como JSON e a resposta é `400`.
- Identificadores são UUID em texto. A API aceita letras maiúsculas ou minúsculas e
  sempre devolve minúsculas.
- Datas e horas em ISO 8601, em UTC: `2026-12-01T14:30:00Z`. Podem trazer fração de
  segundo.
- Listas vêm em `{"items": [...]}`, completas, sem paginação. Lista vazia é
  `{"items": []}`.
- Campo desconhecido na requisição é erro.
- CORS: a API aceita `GET` e `POST` das origens em `CORS_ORIGINS`.
- Valores monetários são inteiros em centavos, em campos com sufixo `_cents`
  ([ADR 0001](adr/0001-dinheiro-em-centavos.md)). A moeda é sempre o real.

## Autenticação

Não há. Qualquer pessoa com acesso à API vê e cria grupos, participantes e despesas
([ADR 0003](adr/0003-sem-login.md)). Use somente em ambiente local, com dados fictícios.

## Formato de erros

Todo erro tratado pela API tem este corpo:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Dados inválidos.",
    "fields": [
      {
        "field": "name",
        "code": "too_long",
        "message": "O nome pode ter no máximo 80 caracteres."
      }
    ]
  }
}
```

- `code` é estável: a tela decide o que fazer por ele.
- `message` é um texto em português que pode ser mostrado. Pode mudar sem aviso.
- `fields` está sempre presente; é uma lista vazia quando o erro não é de um campo.

| Status | `error.code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | requisição inválida |
| `404` | `group_not_found` | o grupo não existe |
| `404` | `not_found` | a rota não existe |
| `405` | `method_not_allowed` | método não aceito na rota |
| `409` | `participant_name_taken` | já há participante com esse nome no grupo |
| `500` | `internal_error` | falha inesperada; sem detalhes internos |

O formato vale também para os erros que o FastAPI gera sozinho. Erro de validação, que no
FastAPI seria `422`, responde `400` nesta API (inclusive na documentação em `/docs`).
Falha de rede ou resposta fora deste formato (pode ocorrer em um `500`): a tela mostra uma
mensagem genérica e permite tentar de novo.

### Erros de campo (`400`)

`field` é o nome do campo, `group_id` para o parâmetro do caminho, ou `body` quando o
problema é o corpo inteiro. Vem no máximo um erro por campo; em uma lista, o `field` é o
nome da lista, sem posição.

| `fields[].code` | Quando |
| --- | --- |
| `required` | campo obrigatório ou corpo ausente; `null`; texto vazio ou só com espaços; lista vazia |
| `invalid_type` | tipo errado, como número em `name` ou lista no lugar do objeto |
| `invalid_characters` | caractere de controle, invisível ou não permitido, ou nome sem letra, número, pontuação ou símbolo |
| `too_long` | acima do limite de caracteres, ou de itens em uma lista |
| `unknown_field` | campo que a rota não aceita |
| `invalid_json` | corpo que não é JSON válido |
| `invalid_format` | identificador que não é um UUID |
| `out_of_range` | número fora dos limites |
| `duplicate` | item repetido em uma lista |
| `not_in_group` | participante que não existe no grupo |

Ordem de verificação da requisição:

1. formato dos campos (`400`);
2. existência do grupo (`404`);
3. participantes citados no corpo pertencem ao grupo (`400`, `not_in_group`);
4. conflito (`409`).

## Regras para nomes

Valem para o `name` de grupo e de participante. A API aplica nesta ordem:

1. O valor precisa ser texto (`invalid_type`).
2. Normaliza em Unicode NFC.
3. Remove espaços das pontas e troca cada sequência de espaços em branco (inclusive
   tabulação e quebra de linha) por um espaço.
4. Rejeita [caracteres não permitidos](#caracteres-não-permitidos), como os de controle
   que restarem e os invisíveis (`invalid_characters`).
5. Rejeita o resultado vazio (`required`).
6. Exige ao menos uma letra, número, pontuação ou símbolo, categorias `L`, `N`, `P` ou
   `S` (`invalid_characters`).
7. Confere o limite, contado em caracteres Unicode (code points): **80** para grupo e
   **50** para participante (`too_long`).

O nome é salvo e devolvido já normalizado. Na tela, conte com `[...name].length`, porque
`name.length` e `maxLength` contam um emoji como 2 ou mais.

### Caracteres não permitidos

Sem esta regra, `Ana` e `Ana` seguido de um caractere invisível seriam dois participantes
com o mesmo nome na tela. A API não remove esses caracteres em silêncio: recusa o nome.

| Rejeitado | Exceção |
| --- | --- |
| Todas as categorias Unicode `C`: `Cc` (controle), `Cf` (formato, como U+200B, U+00AD e U+FEFF), `Cs` (surrogate), `Co` (uso privado) e `Cn` (não atribuído) | U+200D dentro de um emoji composto |
| U+FE00 a U+FE0F (seletores de variação) | U+FE0F depois de um símbolo ou em tecla numérica |
| Invisíveis de outras categorias: U+034F, U+115F, U+1160, U+17B4, U+17B5, U+180B a U+180D, U+180F, U+2800, U+3164, U+FFA0 e U+E0100 a U+E01EF | nenhuma |

As exceções valem somente nestas posições:

- **U+200D:** o caractere anterior é das categorias `So` ou `Sk`, ou é U+FE0F; o seguinte é
  `So` ou `Sm`. No começo ou no fim do nome, ou entre letras, é rejeitado.
- **U+FE0F:** o caractere anterior é das categorias `S` ou `P` e vale U+00A9 ou mais; ou é
  `#`, `*` ou um dígito de `0` a `9`, e o seguinte é U+20E3.

Exemplos, com o nome escrito como em JSON:

| `name` enviado | Resultado |
| --- | --- |
| `"Ana\u200B"` | `400`, `invalid_characters` |
| `"Ana\u200D"` | `400`, `invalid_characters` |
| `"An\u00ADa"` | `400`, `invalid_characters` |
| `"Ana\uFE0F"` | `400`, `invalid_characters` |
| `"Ana 👩\u200D💻"` | aceito |
| `"Ana ❤\uFE0F"` | aceito |

Corpo do erro:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Dados inválidos.",
    "fields": [
      {
        "field": "name",
        "code": "invalid_characters",
        "message": "O nome tem caracteres não permitidos."
      }
    ]
  }
}
```

Limites conhecidos:

- Bandeiras de regiões, como a da Escócia, usam caracteres `Cf` e são rejeitadas.
- Emojis mais novos que a versão do Unicode usada pelo Python da API contam como não
  atribuídos e são rejeitados.
- Nomes apenas parecidos continuam diferentes, como os escritos com letras iguais de
  alfabetos distintos, ou um símbolo com e sem U+FE0F.

A implementação deve ter um teste para cada exemplo acima.

## Regras para despesas

A data da despesa é a da criação; não há campo para informá-la. Não há edição, exclusão
nem login.

### Descrição

`description` segue as [regras para nomes](#regras-para-nomes), inclusive os
[caracteres não permitidos](#caracteres-não-permitidos), com limite de **100** caracteres.
Descrições podem se repetir.

### Valor

`amount_cents` é um número inteiro em JSON, de **1** a **100000000** (R$ 0,01 a
R$ 1.000.000,00).

| `amount_cents` enviado | Resultado |
| --- | --- |
| `1250` | aceito (R$ 12,50) |
| `1` | aceito |
| `100000000` | aceito |
| `0` | `400`, `out_of_range` |
| `-100` | `400`, `out_of_range` |
| `100000001` | `400`, `out_of_range` |
| `12.5` | `400`, `invalid_type` |
| `1250.0` | `400`, `invalid_type` |
| `"1250"` | `400`, `invalid_type` |
| `true` | `400`, `invalid_type` |
| `null` | `400`, `required` |

### Quem pagou

`paid_by_id` é o `id` de um participante do grupo. Quem pagou não precisa estar na
divisão.

### Entre quem dividir

`split_between_ids` é opcional:

- **ausente:** todos os participantes que o grupo tem no momento;
- **presente:** de 1 a 500 `id`s de participantes do grupo, sem repetição.

`null` e `[]` são erro (`required`), para ninguém dividir com todos por engano. O limite de
500 vale para a lista enviada, não para o tamanho do grupo. A API confere nesta ordem e
devolve só o primeiro erro do campo:

1. é uma lista (`invalid_type`; `null` é `required`);
2. não está vazia (`required`);
3. tem no máximo 500 itens (`too_long`);
4. item a item, na ordem enviada: é um texto (`invalid_type`) com um UUID
   (`invalid_format`);
5. não há repetidos, comparando os UUIDs sem diferenciar maiúsculas (`duplicate`);
6. depois de confirmado o grupo, todos pertencem a ele (`not_in_group`).

### Divisão

A divisão é em partes iguais. Com `total = amount_cents` e `n` pessoas:

1. cada pessoa recebe `total // n` (divisão inteira);
2. sobram `total % n` centavos, entregues um a um às primeiras pessoas da divisão na
   ordem de inclusão no grupo, a mesma de
   [`GET /groups/{group_id}/participants`](#get-groupsgroup_idparticipants).

A ordem de `split_between_ids` não muda o resultado. A soma das partes é sempre igual ao
total. Nos exemplos, A, B, C… foram adicionados ao grupo nessa ordem:

| Total | Divisão enviada | Partes |
| --- | --- | --- |
| `1000` | A, B, C | A `334`, B `333`, C `333` |
| `1000` | C, B, A | A `334`, B `333`, C `333` |
| `1001` | A, B, C | A `334`, B `334`, C `333` |
| `999` | A, B, C | A `333`, B `333`, C `333` |
| `100` | A, B, C, D, E, F, G | A `15`, B `15`, C a G `14` cada |
| `1000` | C, B | B `500`, C `500` |
| `1` | A, B, C | A `1`, B `0`, C `0` |
| `5000` | A | A `5000` |

As partes são gravadas na criação ([ADR 0004](adr/0004-despesas-e-divisao.md)):
participante adicionado depois não entra em despesa antiga.

## Valores em reais na tela

A API só trabalha com centavos. A tela converte o texto digitado sem passar por número
decimal:

1. Remove espaços das pontas e um `R$` no começo, com os espaços que o seguem. Espaço é
   tudo o que `trim()` e `\s` do JavaScript tratam como espaço, inclusive o não separável
   (U+00A0), que o `Intl` escreve entre `R$` e o número.
2. Aceita somente `^([1-9][0-9]{0,2}(\.[0-9]{3})+|0|[1-9][0-9]*)(,[0-9]{1,2})?$`: ponto
   só como separador de milhar, vírgula como decimal e nenhum zero à esquerda (`0,50` é
   aceito; `00,50` não).
3. Calcula `reais * 100 + centavos`, com números inteiros: os `reais` sem os pontos, e os
   `centavos` completados à direita até dois dígitos (`5` vira `50`; sem vírgula, `0`).
4. Confere os [limites do valor](#valor).

| Digitado | `amount_cents` |
| --- | --- |
| `12` | `1200` |
| `12,5` | `1250` |
| `12,50` | `1250` |
| `12,05` | `1205` |
| `0,01` | `1` |
| `1234,56` | `123456` |
| `1.234,56` | `123456` |
| `1.234` | `123400` |
| `R$ 1.000.000,00` | `100000000` |
| `"R$\u00A012,50"` (texto em JavaScript, como o `Intl` escreve) | `1250` |
| `12.34` | recusado |
| `0.500` | recusado |
| `0,005` | recusado |
| `12,` | recusado |
| `012,50` | recusado |
| `0012` | recusado |
| `01.234,56` | recusado |
| `-1` | recusado |
| `0` | recusado (abaixo do mínimo) |
| `1.000.000,01` | recusado (acima do máximo) |

Para exibir, use `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`
sobre `centavos / 100`. Essa divisão serve só para mostrar o valor.

## Objetos

### Group

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `name` | texto | 1 a 80 caracteres |
| `created_at` | data e hora | gerada pela API |

### Participant

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `group_id` | UUID | grupo a que pertence |
| `name` | texto | 1 a 50 caracteres, único no grupo |
| `created_at` | data e hora | gerada pela API |

### Expense

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `group_id` | UUID | grupo a que pertence |
| `description` | texto | 1 a 100 caracteres |
| `amount_cents` | inteiro | total em centavos |
| `paid_by_id` | UUID | participante que pagou |
| `shares` | lista de Share | uma por pessoa da divisão, na ordem de inclusão no grupo |
| `created_at` | data e hora | gerada pela API |

### Share

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `participant_id` | UUID | pessoa que divide |
| `share_cents` | inteiro | parte dela, em centavos; pode ser `0` |

## Rotas

### POST /groups

Cria um grupo, sem participantes.

- Autenticação: não

Requisição

```json
{ "name": "Viagem de férias" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `name` | texto | sim | [regras para nomes](#regras-para-nomes), até 80 |

Resposta de sucesso: `201`

```json
{
  "id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Viagem de férias",
  "created_at": "2026-12-01T14:30:00Z"
}
```

Grupos podem ter o mesmo nome. Repetir a requisição cria outro grupo: a tela desabilita o
botão enquanto envia.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | corpo ou `name` inválido |

### GET /groups

Lista todos os grupos, do mais novo para o mais antigo (`created_at` decrescente;
empate por `id`).

- Autenticação: não

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
      "name": "Viagem de férias",
      "created_at": "2026-12-01T14:30:00Z"
    }
  ]
}
```

Não há rota para um grupo só: a tela obtém o nome do grupo nesta lista.

### POST /groups/{group_id}/participants

Adiciona um participante ao grupo, pelo nome.

- Autenticação: não

Requisição

```json
{ "name": "Ana" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo existente |
| `name` | texto | sim | [regras para nomes](#regras-para-nomes), até 50; único no grupo |

A comparação de nomes ignora maiúsculas e minúsculas, mas diferencia acentos: com `João`
no grupo, `joão` é recusado e `Joao` é aceito. O mesmo nome pode existir em outro grupo.

A comparação é a do `lower()` do PostgreSQL, aplicada ao nome já normalizado, e quem a
garante é o [índice único](ARCHITECTURE.md#modelo-de-dados). A API não compara com outro
algoritmo: o `casefold()` do Python, por exemplo, trata `ß` como `ss`, e o `lower()` não.

Resposta de sucesso: `201`

```json
{
  "id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Ana",
  "created_at": "2026-12-01T14:31:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id`, corpo ou `name` inválido |
| `404` | `group_not_found` | o grupo não existe |
| `409` | `participant_name_taken` | nome já usado no grupo |

Corpo do `404`:

```json
{
  "error": {
    "code": "group_not_found",
    "message": "Grupo não encontrado.",
    "fields": []
  }
}
```

Corpo do `409`:

```json
{
  "error": {
    "code": "participant_name_taken",
    "message": "Já existe um participante com esse nome no grupo.",
    "fields": []
  }
}
```

### GET /groups/{group_id}/participants

Lista os participantes do grupo, na ordem em que foram adicionados (`created_at`
crescente; empate por `id`).

- Autenticação: não

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
      "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
      "name": "Ana",
      "created_at": "2026-12-01T14:31:00Z"
    }
  ]
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `404` | `group_not_found` | o grupo não existe |

Os corpos de `400` e `404` seguem o [formato de erros](#formato-de-erros), como nos
exemplos acima.

### POST /groups/{group_id}/expenses

Lança uma despesa no grupo e calcula a parte de cada pessoa.

- Autenticação: não

Requisição, dividindo com todos:

```json
{
  "description": "Mercado",
  "amount_cents": 1000,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35"
}
```

Requisição, dividindo só com algumas pessoas:

```json
{
  "description": "Mercado",
  "amount_cents": 1000,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "split_between_ids": [
    "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
    "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64"
  ]
}
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo existente |
| `description` | texto | sim | [descrição](#descrição), até 100 |
| `amount_cents` | inteiro | sim | [valor](#valor), de 1 a 100000000 |
| `paid_by_id` | UUID | sim | [participante do grupo](#quem-pagou) |
| `split_between_ids` | lista de UUID | não | [entre quem dividir](#entre-quem-dividir) |

Resposta de sucesso: `201`. Exemplo da primeira requisição, em um grupo com três
participantes:

```json
{
  "id": "9a4e6b20-1c5d-4f87-b3a9-0d2e8c6f4a17",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "description": "Mercado",
  "amount_cents": 1000,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "shares": [
    { "participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35", "share_cents": 334 },
    { "participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64", "share_cents": 333 },
    { "participant_id": "e5f1b3a8-7c26-4d90-9b4e-1a8d6c0f2e73", "share_cents": 333 }
  ],
  "created_at": "2026-12-01T14:32:00Z"
}
```

Repetir a requisição lança outra despesa, e não há como excluir: é uma limitação
conhecida. A tela trava o botão enquanto envia. Se não houver resposta, ela mantém o
formulário preenchido, recarrega a lista e só então permite reenviar, pedindo para
conferir se a despesa já entrou.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id`, corpo ou campo inválido; participante fora do grupo |
| `404` | `group_not_found` | o grupo não existe |

Um grupo sem participantes não aceita despesas: `paid_by_id` não pertence a ele
(`not_in_group`).

Corpo do `400` com dois participantes de fora do grupo:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Dados inválidos.",
    "fields": [
      {
        "field": "paid_by_id",
        "code": "not_in_group",
        "message": "Quem pagou precisa ser participante do grupo."
      },
      {
        "field": "split_between_ids",
        "code": "not_in_group",
        "message": "Escolha somente participantes do grupo."
      }
    ]
  }
}
```

### GET /groups/{group_id}/expenses

Lista as despesas do grupo, com a parte de cada pessoa, da mais nova para a mais antiga
(`created_at` decrescente; empate por `id`).

- Autenticação: não

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "id": "7c3d1f84-5a92-4e0b-8c67-2f9b4d1a6e35",
      "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
      "description": "Táxi",
      "amount_cents": 2500,
      "paid_by_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
      "shares": [
        { "participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35", "share_cents": 1250 },
        { "participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64", "share_cents": 1250 }
      ],
      "created_at": "2026-12-01T14:33:00Z"
    }
  ]
}
```

Os nomes vêm de
[`GET /groups/{group_id}/participants`](#get-groupsgroup_idparticipants). Se aparecer um
`id` desconhecido, a tela recarrega os participantes.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `404` | `group_not_found` | o grupo não existe |

<!--
Modelo para cada rota nova. Copie para a seção "Rotas" e inclua na tabela do início.

### MÉTODO /caminho

Descrição em uma frase.

- Autenticação: sim | não

Requisição

```json
{}
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |

Resposta de sucesso: `código`

```json
{}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
-->

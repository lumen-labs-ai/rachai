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

## Convenções

- Endereço local: `http://localhost:8000`. Sem prefixo de versão e sem barra no final.
- Corpo em JSON, com `Content-Type: application/json`. Campos em `snake_case`. Com outro
  tipo, ou sem o cabeçalho, o corpo não é lido como JSON e a resposta é `400`.
- Identificadores são UUID em texto.
- Datas e horas em ISO 8601, em UTC: `2026-12-01T14:30:00Z`. Podem trazer fração de
  segundo.
- Listas vêm em `{"items": [...]}`, completas, sem paginação. Lista vazia é
  `{"items": []}`.
- Campo desconhecido na requisição é erro.
- CORS: a API aceita `GET` e `POST` das origens em `CORS_ORIGINS`.
- Valores monetários são inteiros em centavos, em campos com sufixo `_cents`
  ([ADR 0001](adr/0001-dinheiro-em-centavos.md)). As rotas atuais não têm valores.

## Autenticação

Não há. Qualquer pessoa com acesso à API vê e cria grupos e participantes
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
problema é o corpo inteiro. Vem no máximo um erro por campo.

| `fields[].code` | Quando |
| --- | --- |
| `required` | campo ou corpo ausente, `null`, vazio ou só com espaços |
| `invalid_type` | tipo errado, como número em `name` ou lista no lugar do objeto |
| `invalid_characters` | caractere de controle, invisível ou não permitido, ou nome sem letra, número, pontuação ou símbolo |
| `too_long` | acima do limite de caracteres |
| `unknown_field` | campo que a rota não aceita |
| `invalid_json` | corpo que não é JSON válido |
| `invalid_format` | `group_id` que não é um UUID |

Ordem de verificação da requisição: validação (`400`), existência do grupo (`404`),
conflito (`409`).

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

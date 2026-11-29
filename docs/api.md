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
| [`POST /groups/{group_id}/expenses`](#post-groupsgroup_idexpenses) | implementada |
| [`GET /groups/{group_id}/expenses`](#get-groupsgroup_idexpenses) | implementada |
| [`PUT /groups/{group_id}/expenses/{expense_id}`](#put-groupsgroup_idexpensesexpense_id) | contrato, ainda não implementada |
| [`DELETE /groups/{group_id}/expenses/{expense_id}`](#delete-groupsgroup_idexpensesexpense_id) | contrato, ainda não implementada |
| [`GET /groups/{group_id}/balances`](#get-groupsgroup_idbalances) | contrato, ainda não implementada |

Também ainda não implementados, nas rotas que já existem: o campo `version` da
[despesa](#expense) e os [limites de tamanho](#limites-de-tamanho).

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
- Campo desconhecido no corpo é erro. Parâmetro de consulta desconhecido é ignorado.
- CORS: a API aceita `GET`, `POST`, `PUT` e `DELETE` das origens em `CORS_ORIGINS`.
- Valores monetários são inteiros em centavos, em campos com sufixo `_cents`
  ([ADR 0001](adr/0001-dinheiro-em-centavos.md)). A moeda é sempre o real.

## Autenticação

Não há. Qualquer pessoa com acesso à API vê e cria grupos, participantes e despesas, vê
os saldos e edita ou exclui despesas ([ADR 0003](adr/0003-sem-login.md)). Use somente em
ambiente local, com dados fictícios.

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
| `404` | `expense_not_found` | a despesa não existe no grupo |
| `404` | `not_found` | a rota não existe |
| `405` | `method_not_allowed` | método não aceito na rota |
| `409` | `participant_name_taken` | já há participante com esse nome no grupo |
| `409` | `expense_changed` | a despesa mudou depois da `version` enviada |
| `413` | `payload_too_large` | [corpo grande demais](#limites-de-tamanho) |
| `500` | `internal_error` | falha inesperada; sem detalhes internos |

O formato vale também para os erros que o FastAPI gera sozinho. Erro de validação, que no
FastAPI seria `422`, responde `400` nesta API (inclusive na documentação em `/docs`).
Falha de rede ou resposta fora deste formato (pode ocorrer em um `500`): a tela mostra uma
mensagem genérica e permite tentar de novo.

### Erros de campo (`400`)

`field` é o nome do campo do corpo ou do parâmetro (`group_id`, `expense_id`, `version`),
ou `body` quando o problema é o corpo inteiro. Vem no máximo um erro por campo; em uma
lista, o `field` é o nome da lista, sem posição.

| `fields[].code` | Quando |
| --- | --- |
| `required` | campo obrigatório ou corpo ausente; `null`; texto vazio ou só com espaços; lista vazia |
| `invalid_type` | tipo errado, como número em `name`, lista no lugar do objeto ou `version` que não é inteiro |
| `invalid_characters` | caractere de controle, invisível ou não permitido, ou nome sem letra, número, pontuação ou símbolo |
| `too_long` | acima do limite de caracteres, ou de itens em uma lista |
| `unknown_field` | campo que a rota não aceita |
| `invalid_json` | corpo que não é JSON válido |
| `invalid_format` | identificador que não é um UUID |
| `out_of_range` | número fora dos limites |
| `duplicate` | item repetido em uma lista |
| `not_in_group` | participante que não existe no grupo |

Ordem de verificação da requisição:

1. tamanho do corpo (`413`);
2. formato dos campos e parâmetros (`400`);
3. existência do grupo e, depois, da despesa (`404`);
4. participantes citados no corpo pertencem ao grupo (`400`, `not_in_group`);
5. conflito (`409`).

## Limites de tamanho

### Corpo da requisição

O corpo pode ter até **65.536 bytes** (64 KiB), em qualquer rota. Acima disso a resposta é
`413`, antes de qualquer outra verificação ([ADR 0007](adr/0007-limite-de-tamanho.md)):

- com `Content-Length` acima do limite, a API responde sem ler o corpo;
- sem esse cabeçalho (envio em partes), a API conta os bytes e para de ler ao passar do
  limite.

Um corpo de 65.536 bytes passa por esta conferência; um de 65.537, não. A maior
requisição normal, com 500 participantes na divisão, fica perto de 20 mil bytes. A API
pode encerrar a conexão sem receber o restante: o cliente pode ver uma falha de rede no
lugar do `413`.

```json
{
  "error": {
    "code": "payload_too_large",
    "message": "A requisição é grande demais.",
    "fields": []
  }
}
```

### Texto bruto

`name` e `description` podem ter até **1.000** caracteres (code points) do jeito que
chegam, contando espaços. Acima disso o erro é `too_long`, sem normalizar o texto. É o
passo 2 das [regras para nomes](#regras-para-nomes).

| Enviado em `name` ou `description` | Resultado |
| --- | --- |
| `Ana` e espaços, 1.000 caracteres ao todo | aceito como `Ana` |
| `Ana` e espaços, 1.001 caracteres ao todo | `400`, `too_long` |
| 1.001 espaços | `400`, `too_long` |
| texto de 5 MB | `413`, `payload_too_large` |

## Regras para nomes

Valem para o `name` de grupo e de participante. A API aplica nesta ordem:

1. O valor precisa ser texto (`invalid_type`).
2. Confere o limite do [texto bruto](#texto-bruto) (`too_long`).
3. Normaliza em Unicode NFC.
4. Remove espaços das pontas e troca cada sequência de espaços em branco (inclusive
   tabulação e quebra de linha) por um espaço.
5. Rejeita [caracteres não permitidos](#caracteres-não-permitidos), como os de controle
   que restarem e os invisíveis (`invalid_characters`).
6. Rejeita o resultado vazio (`required`).
7. Exige ao menos uma letra, número, pontuação ou símbolo, categorias `L`, `N`, `P` ou
   `S` (`invalid_characters`).
8. Confere o limite, contado em caracteres Unicode (code points): **80** para grupo e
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

A data da despesa é a da criação; não há campo para informá-la, e editar não a muda. Não
há login, e grupos e participantes não podem ser editados nem excluídos.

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

As partes são gravadas na criação ([ADR 0004](adr/0004-despesas-e-divisao.md)) e
recalculadas a cada [edição](#editar-e-excluir-despesas): participante adicionado depois
não entra sozinho em despesa antiga.

## Editar e excluir despesas

Decisões no [ADR 0006](adr/0006-editar-e-excluir-despesas.md).

### Versão

Toda despesa tem `version`: começa em `1` e sobe 1 a cada edição aceita, mesmo que nada
mude. Para editar ou excluir, envie a `version` que a tela mostrou, um inteiro de **1** a
**2147483647**. Se a despesa mudou depois disso, a resposta é `409` (`expense_changed`) e
nada é alterado. Assim, de duas mudanças feitas sobre a mesma versão, só a primeira vale:

| Primeira mudança aceita | Segunda, com a versão antiga | Resposta da segunda |
| --- | --- | --- |
| edição | edição ou exclusão | `409`, `expense_changed` |
| exclusão | edição ou exclusão | `404`, `expense_not_found` |

### Edição

A edição envia `description`, `amount_cents`, `paid_by_id` e `version`, com as mesmas
regras da criação. `split_between_ids` é opcional e, **diferente da criação**:

- **ausente:** mantém as pessoas que já estão na divisão, quantas forem;
- **presente:** substitui a divisão, com as regras de
  [entre quem dividir](#entre-quem-dividir); `null` e `[]` são erro (`required`).

As partes são sempre recalculadas pela regra de [divisão](#divisão), com o novo total.
Quem entrou no grupo depois da despesa pode passar a pagar ou a dividir, mas só se a
requisição citar essa pessoa. `id`, `group_id` e `created_at` não mudam, e a despesa fica
no mesmo lugar da lista.

Exemplos: despesa de `1000` dividida por A, B e C; depois D entra no grupo.

| `amount_cents` | `split_between_ids` | Partes depois da edição |
| --- | --- | --- |
| `1000` | ausente | A `334`, B `333`, C `333` |
| `900` | ausente | A `300`, B `300`, C `300` |
| `1000` | A, B, C, D | A, B, C e D `250` cada |
| `1000` | D | D `1000` |

### Exclusão

Apaga a despesa e as partes, de forma definitiva: não há como desfazer. A tela pede
confirmação antes.

### Na tela

- A edição começa com os valores atuais; o valor pode ser preenchido como o `Intl` o
  exibe, que a [leitura](#valores-em-reais-na-tela) aceita.
- Se as pessoas marcadas não mudaram, não envie `split_between_ids`.
- No `409`, recarregue despesas e saldos, mostre a despesa atual e peça para refazer a
  edição ou confirmar de novo a exclusão. Nunca reenvie sozinho com a versão nova.
- No `404` `expense_not_found`, recarregue a lista; em uma exclusão, o resultado desejado
  já aconteceu.
- Sem resposta, recarregue a lista antes de permitir reenviar.
- Depois de criar, editar ou excluir, recarregue os saldos.

## Saldos

Calculados na leitura, a partir das despesas atuais do grupo; nada é gravado
([ADR 0005](adr/0005-saldos-e-transferencias.md)). Para cada participante:

- `paid_cents`: soma dos `amount_cents` das despesas que ele pagou;
- `share_cents`: soma das partes dele;
- `balance_cents = paid_cents - share_cents`: positivo, tem a receber; negativo, deve;
  `0`, está quite.

A soma dos `balance_cents` de um grupo é sempre `0`. Os três campos são inteiros e podem
passar do limite de uma despesa.

Exemplo: A paga `3000`, divididos por A, B e C. A tem `paid_cents` `3000`, `share_cents`
`1000` e `balance_cents` `2000`; B e C ficam com `-1000` cada. As transferências são
B→A `1000` e C→A `1000`.

### Consultas ao banco

A resposta `200` usa sempre **4 consultas** (`SELECT`), com qualquer número de despesas e
de participantes, inclusive nenhum:

1. o grupo;
2. os participantes, na ordem de inclusão;
3. a soma de `amount_cents` por pagador;
4. a soma de `share_cents` por participante, nas despesas do grupo.

As somas são feitas no PostgreSQL (`sum` com `GROUP BY`): a API não carrega as despesas
nem as partes. As quatro consultas leem um único retrato do banco.

### Transferências sugeridas

Dizem quem paga quanto a quem para zerar os saldos:

1. Quem tem o maior valor a pagar transfere para quem tem o maior valor a receber. O
   `amount_cents` é o menor dos dois valores.
2. Em empate, de cada lado, vem primeiro quem entrou antes no grupo.
3. Desconte o valor dos dois e repita até ninguém dever.

A lista sai na ordem em que as transferências são geradas. Os mesmos dados dão sempre a
mesma lista. Cada transferência tem ao menos 1 centavo, ninguém paga e recebe ao mesmo
tempo e, com `k` pessoas de saldo diferente de zero, há no máximo `k - 1` transferências.
O resultado não garante o menor número possível: na última linha da tabela, seriam
possíveis 3.

Nos exemplos, A, B, C… foram adicionados ao grupo nessa ordem:

| Saldos | Transferências, em ordem |
| --- | --- |
| A `0`, B `0` | nenhuma |
| A `666`, B `-333`, C `-333` | B→A `333`, C→A `333` |
| A `1000`, B `-400`, C `-600` | C→A `600`, B→A `400` |
| A `500`, B `500`, C `-500`, D `-500` | C→A `500`, D→B `500` |
| A `700`, B `300`, C `-500`, D `-500` | C→A `500`, D→B `300`, D→A `200` |
| A `600`, B `400`, C `-400`, D `-300`, E `-300` | C→A `400`, D→B `300`, E→A `200`, E→B `100` |

Não há como marcar uma dívida como paga: as sugestões só mudam quando as despesas mudam.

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
| `version` | inteiro | começa em 1 e sobe a cada [edição](#versão) |

### Share

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `participant_id` | UUID | pessoa que divide |
| `share_cents` | inteiro | parte dela, em centavos; pode ser `0` |

### Balance

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `participant_id` | UUID | participante |
| `paid_cents` | inteiro | quanto pagou, em centavos |
| `share_cents` | inteiro | soma das partes dele, em centavos |
| `balance_cents` | inteiro | `paid_cents - share_cents`; negativo quando deve |

### Transfer

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `from_participant_id` | UUID | quem paga |
| `to_participant_id` | UUID | quem recebe |
| `amount_cents` | inteiro | valor da transferência, em centavos; ao menos `1` |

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
  "created_at": "2026-12-01T14:32:00Z",
  "version": 1
}
```

Repetir a requisição lança outra despesa; a repetida pode ser
[excluída](#exclusão). A tela trava o botão enquanto envia. Se não houver resposta, ela mantém o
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
      "created_at": "2026-12-01T14:33:00Z",
      "version": 1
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

### PUT /groups/{group_id}/expenses/{expense_id}

Substitui os dados de uma despesa e recalcula as partes.

- Autenticação: não

Requisição, mantendo as mesmas pessoas na divisão:

```json
{
  "description": "Mercado do mês",
  "amount_cents": 1200,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "version": 1
}
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo existente |
| `expense_id` (caminho) | UUID | sim | despesa do grupo |
| `description` | texto | sim | [descrição](#descrição), até 100 |
| `amount_cents` | inteiro | sim | [valor](#valor), de 1 a 100000000 |
| `paid_by_id` | UUID | sim | [participante do grupo](#quem-pagou) |
| `split_between_ids` | lista de UUID | não | [regras da edição](#edição) |
| `version` | inteiro | sim | [versão](#versão) atual da despesa |

Resposta de sucesso: `200`, com a despesa atualizada

```json
{
  "id": "9a4e6b20-1c5d-4f87-b3a9-0d2e8c6f4a17",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "description": "Mercado do mês",
  "amount_cents": 1200,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "shares": [
    { "participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35", "share_cents": 400 },
    { "participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64", "share_cents": 400 },
    { "participant_id": "e5f1b3a8-7c26-4d90-9b4e-1a8d6c0f2e73", "share_cents": 400 }
  ],
  "created_at": "2026-12-01T14:32:00Z",
  "version": 2
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador, corpo ou campo inválido; participante fora do grupo |
| `404` | `group_not_found` | o grupo não existe |
| `404` | `expense_not_found` | a despesa não existe nesse grupo |
| `409` | `expense_changed` | a `version` enviada não é a atual |

Corpo do `409`:

```json
{
  "error": {
    "code": "expense_changed",
    "message": "A despesa foi alterada. Recarregue e tente de novo.",
    "fields": []
  }
}
```

Não há rota para ler uma despesa só: `GET` neste endereço responde `405`.

### DELETE /groups/{group_id}/expenses/{expense_id}

Exclui uma despesa e as partes dela.

- Autenticação: não

Requisição, sem corpo:

```text
DELETE /groups/3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10/expenses/9a4e6b20-1c5d-4f87-b3a9-0d2e8c6f4a17?version=2
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo existente |
| `expense_id` (caminho) | UUID | sim | despesa do grupo |
| `version` (consulta) | inteiro | sim | [versão](#versão) atual da despesa |

| Consulta | Resultado |
| --- | --- |
| `?version=2` | aceito |
| sem `version` | `400`, `required` |
| `?version=`, `?version=abc` ou `?version=1.5` | `400`, `invalid_type` |
| `?version=0` ou `?version=2147483648` | `400`, `out_of_range` |

Resposta de sucesso: `204`, sem corpo. A tela não deve tentar ler JSON nessa resposta.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador ou `version` inválido ou ausente |
| `404` | `group_not_found` | o grupo não existe |
| `404` | `expense_not_found` | a despesa não existe nesse grupo, ou já foi excluída |
| `409` | `expense_changed` | a `version` enviada não é a atual |

Corpo do `404` da despesa:

```json
{
  "error": {
    "code": "expense_not_found",
    "message": "Despesa não encontrada.",
    "fields": []
  }
}
```

### GET /groups/{group_id}/balances

Mostra o [saldo](#saldos) de cada participante e as transferências sugeridas.

- Autenticação: não

Resposta de sucesso: `200`. Por trazer duas listas, não usa `{"items": [...]}`.
`balances` traz todos os participantes do grupo, na ordem de inclusão. Exemplo com duas despesas: `1000`, paga por A e dividida por A, B e C; e
`2500`, paga por B e dividida por A e B.

```json
{
  "balances": [
    {
      "participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
      "paid_cents": 1000,
      "share_cents": 1584,
      "balance_cents": -584
    },
    {
      "participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
      "paid_cents": 2500,
      "share_cents": 1583,
      "balance_cents": 917
    },
    {
      "participant_id": "e5f1b3a8-7c26-4d90-9b4e-1a8d6c0f2e73",
      "paid_cents": 0,
      "share_cents": 333,
      "balance_cents": -333
    }
  ],
  "transfers": [
    {
      "from_participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
      "to_participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
      "amount_cents": 584
    },
    {
      "from_participant_id": "e5f1b3a8-7c26-4d90-9b4e-1a8d6c0f2e73",
      "to_participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
      "amount_cents": 333
    }
  ]
}
```

Grupo sem participantes: as duas listas vazias. Grupo sem despesas: saldos `0` e
`transfers` vazia.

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

# Arquitetura do Rachaí

Rachaí é um sistema para dividir contas entre amigos. Este documento descreve a fundação
técnica, grupos e participantes e despesas com divisão igual (implementadas na API).
Também define saldos, edição e exclusão de despesas e limites de tamanho, ainda não
implementados.

Quando o código e este documento divergirem, corrija um dos dois no mesmo PR.

## Visão geral

```mermaid
flowchart LR
  B[Navegador] -->|arquivos da aplicação| W[web<br/>Vite + React<br/>:5173]
  B -->|HTTP + JSON| A[api<br/>FastAPI<br/>:8000]
  A -->|SQLAlchemy| D[(db<br/>PostgreSQL 16)]
```

Um monorepo, duas aplicações e um banco. No ambiente local, o Docker Compose sobe os
três serviços: `db`, `api` e `web`.

## Estrutura do repositório

```text
apps/
  api/                 API em Python
  web/                 Aplicação web
docs/
  ARCHITECTURE.md      Este documento
  api.md               Contrato da API
  adr/                 Decisões de arquitetura, uma por arquivo
.github/               Templates e workflows
docker-compose.yml     Ambiente local
```

## API (`apps/api`)

Python 3.12, FastAPI, Pydantic, SQLAlchemy 2, psycopg 3, Alembic e pytest
([ADR 0002](adr/0002-persistencia.md)).

Organização por camadas, criadas quando houver o que colocar nelas:

| Camada | Pasta ou arquivo em `apps/api` | Responsabilidade |
| --- | --- | --- |
| rotas | `app/routers/` | HTTP: validar entrada, chamar a regra, devolver a resposta |
| schemas | `app/schemas/` | formatos de entrada e saída (Pydantic) |
| serviços | `app/services/` | regras de negócio, sem depender de HTTP |
| modelos | `app/models/` | tabelas (SQLAlchemy) |
| banco | `app/db.py` | conexão e sessão por requisição |
| erros | `app/errors.py` | erros de domínio e conversão para o formato do contrato |
| migrações | `alembic.ini`, `migrations/` | esquema do banco (Alembic) |

- Rota não faz consulta complexa nem contém regra de negócio.
- Modelos do banco não são devolvidos direto: a resposta passa por um schema.
- O esquema do banco muda somente por migração Alembic.
- `GET /health` responde `200` com `{"status":"ok"}` e indica que a API está no ar.

## Web (`apps/web`)

React, TypeScript, Vite e Tailwind, com React Router (rotas), TanStack Query (dados do
servidor) e Vitest com Testing Library (testes).

| Pasta em `apps/web/src` | Responsabilidade |
| --- | --- |
| `pages/` | uma tela por rota: `/` (grupos), `/grupos/:groupId` (participantes), `/grupos/:groupId/despesas` (lançar, editar e excluir) e `/grupos/:groupId/saldos` (saldos) |
| `components/` | partes reaproveitadas das telas |
| `api/` | chamadas, tipos, erros, consultas e a API simulada |
| `lib/` | funções sem interface, como a conferência de nomes e a [conversão de reais](api.md#valores-em-reais-na-tela) |

- O acesso à API fica concentrado em um módulo; componentes não montam URLs.
- Dados do servidor ficam no TanStack Query. Estado global próprio só com necessidade
  real.
- Enquanto uma rota não existe, o frontend usa dados simulados que seguem
  `docs/api.md`: `npm run dev:mock`. Os testes usam a mesma simulação, que não entra no
  build normal.

## Dados

- PostgreSQL 16, inclusive nos testes da API, para não haver diferença de comportamento.
- Valores monetários são inteiros em centavos
  ([ADR 0001](adr/0001-dinheiro-em-centavos.md)).

### Modelo de dados

#### Grupos e participantes

Criado pela migração `0001`.

```mermaid
erDiagram
  groups ||--o{ participants : tem
  groups {
    uuid id PK
    varchar_80 name
    timestamptz created_at
  }
  participants {
    uuid id PK
    uuid group_id FK
    varchar_50 name
    timestamptz created_at
  }
```

Classes `Group` e `Participant`; tabelas `groups` e `participants`.

| Tabela | Coluna | Tipo | Regras |
| --- | --- | --- | --- |
| `groups` | `id` | `uuid` | chave primária, gerada pela API |
| `groups` | `name` | `varchar(80)` | obrigatória; repetição permitida |
| `groups` | `created_at` | `timestamptz` | obrigatória, padrão `now()` |
| `participants` | `id` | `uuid` | chave primária, gerada pela API |
| `participants` | `group_id` | `uuid` | obrigatória, referencia `groups.id` |
| `participants` | `name` | `varchar(50)` | obrigatória |
| `participants` | `created_at` | `timestamptz` | obrigatória, padrão `now()` |

| Índice ou restrição | Definição | Motivo |
| --- | --- | --- |
| `uq_participants_group_id_lower_name` | único em `(group_id, lower(name))` | impede nome repetido no grupo, mesmo com requisições simultâneas; também atende a busca por `group_id` |
| `ck_groups_name_not_empty` | `name <> ''` | proteção além da API |
| `ck_participants_name_not_empty` | `name <> ''` | proteção além da API |

- O índice por `lower(name)` é uma expressão: escreva-o na migração e confira, porque o
  autogenerate do Alembic pode não detectá-lo. A comparação de maiúsculas é a do `lower`
  do PostgreSQL; teste com nomes acentuados (`JOÃO` e `joão`).
- A normalização do nome ([regras](api.md#regras-para-nomes)) acontece na API, antes de
  salvar.
- Não há exclusão: a chave estrangeira não tem `ON DELETE CASCADE`.

#### Despesas

Criado pela migração `0002`. A coluna `version` está prevista para uma migração nova, em
que as despesas existentes recebem `1`.

```mermaid
erDiagram
  groups ||--o{ expenses : tem
  participants ||--o{ expenses : pagou
  expenses ||--|{ expense_shares : divide
  participants ||--o{ expense_shares : deve
  expenses {
    uuid id PK
    uuid group_id FK
    uuid paid_by_id FK
    varchar_100 description
    bigint amount_cents
    timestamptz created_at
    integer version
  }
  expense_shares {
    uuid expense_id PK, FK
    uuid participant_id PK, FK
    bigint share_cents
  }
```

Classes `Expense` e `ExpenseShare`; tabelas `expenses` e `expense_shares`. Todas as
colunas são obrigatórias.

| Tabela | Coluna | Tipo | Regras |
| --- | --- | --- | --- |
| `expenses` | `id` | `uuid` | chave primária, gerada pela API |
| `expenses` | `group_id` | `uuid` | referencia `groups.id` |
| `expenses` | `paid_by_id` | `uuid` | referencia `participants.id` |
| `expenses` | `description` | `varchar(100)` | repetição permitida |
| `expenses` | `amount_cents` | `bigint` | total da despesa |
| `expenses` | `created_at` | `timestamptz` | padrão `now()` |
| `expenses` | `version` | `integer` | padrão `1`; sobe a cada edição |
| `expense_shares` | `expense_id` | `uuid` | referencia `expenses.id` |
| `expense_shares` | `participant_id` | `uuid` | referencia `participants.id` |
| `expense_shares` | `share_cents` | `bigint` | parte da pessoa |

| Índice ou restrição | Definição | Motivo |
| --- | --- | --- |
| `pk_expense_shares` | chave primária `(expense_id, participant_id)` | uma parte por pessoa; atende a busca por despesa |
| `ix_expenses_group_id_created_at` | `(group_id, created_at)` | lista as despesas do grupo |
| `ck_expenses_description_not_empty` | `description <> ''` | proteção além da API |
| `ck_expenses_amount_cents_range` | `amount_cents BETWEEN 1 AND 100000000` | proteção além da API |
| `ck_expense_shares_share_cents_not_negative` | `share_cents >= 0` | proteção além da API |
| `ck_expenses_version_positive` | `version >= 1` | proteção além da API |

- O pagador e as pessoas da divisão pertencerem ao grupo, e a soma das partes ser igual ao
  total, são garantidos pelo serviço, em uma só transação
  ([ADR 0004](adr/0004-despesas-e-divisao.md)).
- O cálculo da [divisão](api.md#divisão) é uma função sem banco nem HTTP em
  `app/services/`.
- A lista de despesas carrega as partes em lotes, nunca com uma consulta por despesa. Com
  o `selectinload` do SQLAlchemy, é uma consulta de partes a cada 500 despesas. Isso vale
  só para a lista: os saldos têm [número fixo de consultas](api.md#consultas-ao-banco).
- Nenhuma chave estrangeira tem `ON DELETE CASCADE`: a exclusão de uma despesa apaga, no
  serviço e na mesma transação, as partes e depois a despesa.

#### Concorrência e saldos

Previsto com a edição, a exclusão e os saldos
([ADR 0005](adr/0005-saldos-e-transferencias.md) e
[ADR 0006](adr/0006-editar-e-excluir-despesas.md)).

- Editar e excluir, em uma só transação: bloquear a linha da despesa
  (`SELECT ... FOR UPDATE`), conferir o grupo, os participantes e a `version`, e gravar.
  Na edição, apague as partes antigas e envie esse comando ao banco (`flush`) antes de
  inserir as novas, que repetem a chave primária; depois some 1 à `version`.
- A lista de despesas e os saldos leem totais e partes em consultas separadas: cada
  resposta usa um único retrato do banco, em transação `REPEATABLE READ` definida antes
  da primeira consulta. Sem isso, uma edição entre duas leituras misturaria o total de
  uma versão com as partes de outra.
- Os saldos usam sempre [4 consultas](api.md#consultas-ao-banco), com as somas feitas no
  PostgreSQL, sem carregar despesas nem partes.
- O cálculo das [transferências](api.md#transferências-sugeridas) é uma função sem banco
  nem HTTP em `app/services/`.
- `sum()` de `bigint` volta do PostgreSQL como `numeric` (`Decimal` no Python): converta
  para `int`, nunca para `float`.

## Contrato entre web e API

[api.md](api.md) é a fonte da verdade. Rotas, payloads e erros são definidos ali antes
da implementação, para backend e frontend trabalharem em paralelo.

## Configuração

- Tudo o que muda entre ambientes vem de variáveis de ambiente.
- Cada variável aparece em um `.env.example` com valor de exemplo. Arquivos `.env` não
  são versionados.
- Variáveis com prefixo `VITE_` vão para o navegador: nunca guarde segredo nelas.

## Segurança

- Repositório público: nenhum segredo ou dado pessoal versionado.
- Senhas armazenadas somente com hash próprio para senhas (como Argon2id ou bcrypt). A
  escolha do algoritmo e da forma de autenticação terá ADR próprio.
- Toda entrada é validada na API, mesmo que a tela já valide.
- Tamanho da requisição ([ADR 0007](adr/0007-limite-de-tamanho.md), previsto): um
  middleware recusa o corpo acima do [limite](api.md#limites-de-tamanho) antes de lê-lo,
  por dentro do CORS para a tela conseguir ler o `413`; os textos têm limite bruto antes
  de qualquer normalização.
- Quem acessa um recurso precisa ter permissão sobre ele, verificada na API. **Exceção
  atual:** não há login, e grupos, participantes e despesas ficam abertos a quem alcançar a
  API, inclusive para editar e excluir despesas. Uso somente local, com dados fictícios ([ADR 0003](adr/0003-sem-login.md)).
- CORS liberado apenas para as origens configuradas, sem `*` fora do ambiente local.
- Logs não registram senhas, tokens ou dados pessoais.
- Segredos do CI ficam no GitHub Secrets.

## Testes e CI

A cada PR, o GitHub Actions deve rodar:

- API: lint e formatação (ruff) e testes (pytest) com PostgreSQL.
- Web (Node 22): lint (oxlint), testes (Vitest) e build.

Regras de negócio, em especial cálculos com dinheiro, têm testes com casos de borda.

## O que não usamos (por enquanto)

Microsserviços, filas, cache e deploy em nuvem. Só entram com necessidade real,
registrada em um ADR.

## Decisões

| ADR | Decisão |
| --- | --- |
| [0001](adr/0001-dinheiro-em-centavos.md) | Dinheiro em centavos (inteiros) |
| [0002](adr/0002-persistencia.md) | Persistência com SQLAlchemy 2, psycopg 3 e Alembic |
| [0003](adr/0003-sem-login.md) | Grupos sem login, somente para uso local |
| [0004](adr/0004-despesas-e-divisao.md) | Despesas com partes gravadas e divisão determinística |
| [0005](adr/0005-saldos-e-transferencias.md) | Saldos calculados na leitura e transferências determinísticas |
| [0006](adr/0006-editar-e-excluir-despesas.md) | Edição e exclusão de despesas com versão |
| [0007](adr/0007-limite-de-tamanho.md) | Limite de tamanho do corpo e dos textos |

Para uma decisão nova, crie `docs/adr/NNNN-titulo-curto.md` com número sequencial e as
seções Status, Contexto, Decisão e Consequências. Um ADR aceito não é reescrito: um novo
o substitui.

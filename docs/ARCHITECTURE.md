# Arquitetura do Rachaí

Rachaí é um sistema para dividir contas entre amigos. Este documento descreve a fundação
técnica e o desenho da primeira funcionalidade, grupos e participantes, que está definida
mas ainda não implementada.

Quando o código e este documento divergirem, corrija um dos dois no mesmo PR.

## Visão geral

```mermaid
flowchart LR
  B[Navegador] -->|arquivos da aplicação| W[web<br/>Vite + React<br/>:5173]
  B -->|HTTP + JSON| A[api<br/>FastAPI<br/>:8000]
  A -.->|SQLAlchemy, previsto| D[(db<br/>PostgreSQL 16)]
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

Python 3.12, FastAPI, Pydantic e pytest. Previstos, ainda não instalados: SQLAlchemy 2,
psycopg 3 e Alembic ([ADR 0002](adr/0002-persistencia.md)).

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
| `pages/` | uma tela por rota: `/` (grupos) e `/grupos/:groupId` (participantes) |
| `components/` | partes reaproveitadas das telas |
| `api/` | chamadas, tipos, erros, consultas e a API simulada |
| `lib/` | funções sem interface, como a conferência de nomes |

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

Previsto para a primeira migração.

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
- Quem acessa um recurso precisa ter permissão sobre ele, verificada na API. **Exceção
  atual:** não há login, e grupos e participantes ficam abertos a quem alcançar a API. Uso
  somente local, com dados fictícios ([ADR 0003](adr/0003-sem-login.md)).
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

Para uma decisão nova, crie `docs/adr/NNNN-titulo-curto.md` com número sequencial e as
seções Status, Contexto, Decisão e Consequências. Um ADR aceito não é reescrito: um novo
o substitui.

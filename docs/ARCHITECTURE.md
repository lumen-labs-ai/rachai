# Arquitetura do Rachaí

Rachaí é um sistema para dividir contas entre amigos. Este documento descreve a fundação
técnica, grupos e participantes, despesas com divisão igual, edição, exclusão, saldos,
limites de tamanho, login, acesso por grupo, pagamentos e edição e exclusão de grupos e
participantes (implementados na API). Também define a Sprint 5, ainda não implementada:
entrada por convite, login por telefone, troca e recuperação de senha.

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
  plano-https-e-copias.md  Plano de HTTPS e cópias de segurança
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
| `pages/` | uma tela por rota (a Sprint 5 acrescenta convite, recuperação e conta antiga, e troca membros por convites): `/entrar` e `/cadastrar`; com sessão, `/` (grupos da conta), `/grupos/:groupId` (participantes; o dono renomeia e exclui o grupo e os participantes), `/grupos/:groupId/despesas` (lançar, editar e excluir), `/grupos/:groupId/saldos` (saldos e pagamentos) e `/grupos/:groupId/membros` (membros) |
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
- Nenhuma chave estrangeira tem `ON DELETE CASCADE`. A
  [exclusão de grupo e de participante](#pagamentos-e-exclusões) é prevista pelo contrato.

#### Despesas

Criado pela migração `0002`. A coluna `version` veio na `0003`, em que as despesas que já
existiam receberam `1`.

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

Usado pela edição, pela exclusão e pelos saldos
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
- Os saldos usam um [número fixo de consultas](api.md#consultas-ao-banco), com as somas
  feitas no PostgreSQL, sem carregar despesas, partes nem pagamentos.
- O cálculo das [transferências](api.md#transferências-sugeridas) é uma função sem banco
  nem HTTP em `app/services/`.
- `sum()` de `bigint` volta do PostgreSQL como `numeric` (`Decimal` no Python): converta
  para `int`, nunca para `float`.

#### Contas, sessões e acesso

Criado pela migração `0004`, que só cria tabelas: nenhum dado existente muda
([ADR 0008](adr/0008-autenticacao-com-sessao.md) e
[ADR 0009](adr/0009-acesso-por-grupo.md)).

```mermaid
erDiagram
  users ||--o{ sessions : abre
  users ||--o{ group_members : participa
  groups ||--o{ group_members : permite
  users {
    uuid id PK
    varchar_254 email
    text password_hash
    timestamptz created_at
  }
  sessions {
    char_64 token_hash PK
    uuid user_id FK
    timestamptz created_at
    timestamptz expires_at
  }
  group_members {
    uuid group_id PK, FK
    uuid user_id PK, FK
    varchar_6 role
    timestamptz created_at
  }
```

Classes `User`, `Session` (use um nome que não confunda com a sessão do SQLAlchemy, como
`UserSession`) e `GroupMember`. Todas as colunas são obrigatórias.

| Índice ou restrição | Definição | Motivo |
| --- | --- | --- |
| `uq_users_email` | único em `email` | uma conta por e-mail, mesmo em cadastros simultâneos |
| `pk_group_members` | chave primária `(group_id, user_id)` | uma entrada por conta no grupo |
| `uq_group_members_owner` | único em `(group_id)` onde `role = 'owner'` | no máximo um dono |
| `ck_group_members_role` | `role IN ('owner', 'member')` | proteção além da API |
| `ix_group_members_user_id` | `(user_id)` | lista os grupos da conta |
| `ix_sessions_user_id` | `(user_id)` | apaga sessões vencidas da conta |

- Criar grupo grava o grupo e o dono na mesma transação.
- A violação de `uq_users_email` e a de `pk_group_members` viram `409`; a conferência não é
  só uma consulta anterior.
- O acesso é conferido em um só lugar (`app/services/access.py`): uma dependência identifica
  a conta e o grupo, e o serviço busca o grupo junto com o papel antes de qualquer outra
  consulta, depois da validação dos campos (o `400` vem antes do `404`). Nenhuma rota abaixo
  de um grupo busca o grupo por outro caminho.
- A conferência da sessão usa uma transação própria, encerrada antes das consultas da rota:
  o [retrato único](#concorrência-e-saldos) precisa ser definido antes da primeira consulta.
- Sessões vencidas da conta são apagadas no login.

#### Pagamentos e exclusões

Criado pela migração `0005`, que só acrescenta
([ADR 0010](adr/0010-pagamentos.md) e
[ADR 0011](adr/0011-editar-e-excluir-grupos-e-participantes.md)).

```mermaid
erDiagram
  groups ||--o{ payments : tem
  participants ||--o{ payments : paga
  participants ||--o{ payments : recebe
  payments {
    uuid id PK
    uuid group_id FK
    uuid from_participant_id FK
    uuid to_participant_id FK
    bigint amount_cents
    timestamptz created_at
    timestamptz canceled_at
  }
```

Classe `Payment`; tabela `payments`. Todas as colunas são obrigatórias, menos
`canceled_at`. A tabela `groups` ganha `deleted_at`, `timestamptz` opcional.

| Índice ou restrição | Definição | Motivo |
| --- | --- | --- |
| `ix_payments_group_id_created_at` | `(group_id, created_at)` | lista os pagamentos do grupo |
| `ck_payments_amount_cents_range` | `amount_cents BETWEEN 1 AND 100000000` | proteção além da API |
| `ck_payments_different_participants` | `from_participant_id <> to_participant_id` | proteção além da API |

- Grupo com `deleted_at` é tratado como inexistente no mesmo lugar que confere o
  [acesso](#contas-sessões-e-acesso).
- Toda escrita dentro de um grupo começa **bloqueando a linha do grupo** e conferindo que
  ele não foi excluído, antes de ler o que vai conferir:

| Operação | Bloqueio |
| --- | --- |
| adicionar e editar participante; lançar, editar e excluir despesa; desfazer pagamento; adicionar e remover membro | `FOR SHARE` |
| registrar pagamento; excluir participante; editar e excluir grupo | `FOR NO KEY UPDATE` |

- A ordem é sempre grupo e depois despesa. Escolha o bloqueio certo logo na primeira vez:
  pegar o compartilhado e depois pedir o exclusivo causa impasse (*deadlock*).
- Assim, o limite do pagamento é conferido sem que outra escrita mude os saldos no meio, e
  um participante não é excluído enquanto uma despesa passa a citá-lo.
- Leituras não bloqueiam.

#### Sprint 5: pessoa única, convites e telefone

Previsto para uma migração nova, que **só acrescenta**: nenhuma linha, coluna ou tabela é
apagada ([ADR 0013](adr/0013-participante-e-membro-por-convite.md) a
[ADR 0016](adr/0016-migracao-sem-apagar-dados.md)).

```mermaid
erDiagram
  users |o--o{ participants : "é, em cada grupo"
  groups ||--o{ invites : tem
  participants |o--o{ invites : "pode ser assumido"
  users ||--o{ invites : criou
  users {
    varchar_254 email "agora opcional"
    varchar_50 name
    varchar_16 phone
    timestamptz phone_confirmed_at
    char_64 recovery_code_hash
    timestamptz recovery_code_created_at
  }
  participants {
    uuid user_id FK
    varchar_6 role
    timestamptz removed_at
  }
  invites {
    uuid id PK
    uuid group_id FK
    uuid participant_id FK
    uuid created_by FK
    uuid accepted_by FK
    varchar_50 name
    varchar_16 phone
    char_64 token_hash
    timestamptz created_at
    timestamptz expires_at
    timestamptz accepted_at
    timestamptz revoked_at
  }
```

Colunas novas em `users` e `participants` e a tabela `invites`. Opcionais: todas as novas
de `users`; `user_id` e `removed_at`; `participant_id`, `accepted_by`, `accepted_at` e
`revoked_at`. `role` tem padrão `member`.

| Índice ou restrição | Definição | Motivo |
| --- | --- | --- |
| `uq_users_phone` | único em `phone` | uma conta por telefone |
| `ck_users_identifier` | `email IS NOT NULL OR phone IS NOT NULL` | toda conta tem como entrar |
| `uq_participants_group_id_user_id` | único em `(group_id, user_id)` onde há `user_id` | a mesma conta uma vez por grupo |
| `uq_participants_owner` | único em `(group_id)` onde `role = 'owner'` e `removed_at` vazio | no máximo um líder |
| `ck_participants_role` | `role IN ('owner', 'member')` | proteção além da API |
| `uq_invites_token_hash` | único em `token_hash` | busca pelo convite |
| `ix_invites_group_id` | `(group_id)` | lista os pendentes |

- **Ativo** é `user_id` preenchido e `removed_at` vazio. O acesso passa a vir daqui, ainda
  só em `app/services/access.py`.
- `group_members` **continua no banco** e vira somente a lista de lideranças antigas a
  assumir (`GET /claims`), escrita também pelo `assign_groups`. Só a linha `owner` é lida.
- Sessão de conta sem `phone` não vale.
- Apagar um participante sem uso: antes, revogue os convites pendentes dele e esvazie o
  `participant_id` deles, na mesma transação.
- Bloqueios, sempre o grupo primeiro: lançar, editar e excluir despesa, desfazer pagamento,
  criar e revogar convite e editar participante usam `FOR SHARE`; aceitar convite, assumir
  grupo, remover participante, registrar pagamento e editar ou excluir grupo usam
  `FOR NO KEY UPDATE`. Aceitar bloqueia depois a linha do convite (`FOR UPDATE`), para o
  uso único valer com acessos simultâneos.
- A recuperação troca o código com uma atualização condicionada ao hash antigo, para o uso
  único valer.
- A lista de senhas comuns é um arquivo do repositório, carregado uma vez na memória.

## Contrato entre web e API

[api.md](api.md) é a fonte da verdade. Rotas, payloads e erros são definidos ali antes
da implementação, para backend e frontend trabalharem em paralelo.

## Configuração

- Tudo o que muda entre ambientes vem de variáveis de ambiente.
- Cada variável aparece em um `.env.example` com valor de exemplo. Arquivos `.env` não
  são versionados.
- Variáveis com prefixo `VITE_` vão para o navegador: nunca guarde segredo nelas.
- `SESSION_COOKIE_SECURE`: padrão `true`; o Docker Compose local define
  `false`, porque usa HTTP, e o
  [modo celular herda o valor](api.md#modo-celular).

## Segurança

- Repositório público: nenhum segredo ou dado pessoal versionado.
- Senhas somente como hash **Argon2id**, com `argon2-cffi`: memória de
  19456 KiB, 2 iterações e paralelismo 1. Se os parâmetros mudarem, o hash é refeito no
  login. Para e-mail inexistente, confira a senha contra um hash falso fixo. O tamanho
  aceito no cadastro é o do [ADR 0012](adr/0012-tamanho-minimo-da-senha.md).
- Sessão opaca em cookie, conferência de origem e limite de tentativas conforme o
  [contrato](api.md#autenticação). Não há chave secreta de assinatura a guardar.
- O limite de tentativas fica em uma classe na memória da API, com trava, e a API roda em um
  só processo. O uvicorn não deve confiar em cabeçalhos de proxy (`--no-proxy-headers`).
- Toda entrada é validada na API, mesmo que a tela já valide.
- Tamanho da requisição ([ADR 0007](adr/0007-limite-de-tamanho.md)): um
  middleware recusa o corpo acima do [limite](api.md#limites-de-tamanho) antes de lê-lo,
  por dentro do CORS para a tela conseguir ler o `413`; os textos têm limite bruto antes
  de qualquer normalização.
- Quem acessa um recurso precisa ter permissão sobre ele, verificada na API: sessão
  obrigatória e [acesso por grupo](api.md#acesso-aos-grupos)
  ([ADR 0009](adr/0009-acesso-por-grupo.md)).
- Uso somente local, com contas e dados fictícios. No modo celular, o HTTP expõe senha e
  sessão na rede ([ADR 0008](adr/0008-autenticacao-com-sessao.md)).
- CORS liberado apenas para as origens configuradas, com cookies e nunca com `*`.
- Logs não registram senhas, tokens, cookies ou dados pessoais, como e-mails e telefones.
  Nas requisições ao Rachaí, telefone, código de recuperação e token de convite só viajam
  no corpo. O link `wa.me` leva somente o telefone, nunca o token
  ([enviar o convite](api.md#enviar-o-convite)).
- A página `/docs` passa a usar arquivos servidos pela própria API, sem CDN, e o ReDoc é
  desligado (previsto, [issue #62](https://github.com/lumen-labs-ai/rachai/issues/62)).
- HTTPS e cópias de segurança: [plano](plano-https-e-copias.md). Antes de atualizar uma
  instalação com dados, faça uma cópia: o Compose aplica as migrações ao subir.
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
| [0008](adr/0008-autenticacao-com-sessao.md) | Login com e-mail, senha e sessão em cookie (substitui o 0003 no que trata de login) |
| [0009](adr/0009-acesso-por-grupo.md) | Acesso por grupo, com dono e membros |
| [0010](adr/0010-pagamentos.md) | Pagamentos registrados, limitados ao que está em aberto e desfeitos sem apagar |
| [0011](adr/0011-editar-e-excluir-grupos-e-participantes.md) | Exclusão lógica de grupo e exclusão de participante sem uso |
| [0012](adr/0012-tamanho-minimo-da-senha.md) | Senha de 5 a 128 caracteres para o uso local (substituído pelo 0015) |
| [0013](adr/0013-participante-e-membro-por-convite.md) | Participante e membro são a mesma pessoa, que entra por convite (substitui o 0009 e parte do 0011) |
| [0014](adr/0014-telefone-como-identificador.md) | Telefone no lugar do e-mail, sem verificação (substitui o login do 0008) |
| [0015](adr/0015-senhas-e-recuperacao.md) | Senha de 8 a 128 com lista de comuns, troca e código de recuperação |
| [0016](adr/0016-migracao-sem-apagar-dados.md) | Migração da Sprint 5 sem apagar dados |

Para uma decisão nova, crie `docs/adr/NNNN-titulo-curto.md` com número sequencial e as
seções Status, Contexto, Decisão e Consequências. Um ADR aceito não é reescrito: um novo
o substitui.

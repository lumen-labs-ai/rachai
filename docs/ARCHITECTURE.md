# Arquitetura do Rachaí

Rachaí é um sistema para dividir contas entre amigos. Este documento descreve a fundação
técnica. Ainda não há funcionalidade de produto: o que for específico de uma
funcionalidade entra aqui quando ela for definida.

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

Python 3.12, FastAPI, Pydantic e pytest. Previstos, ainda não instalados: SQLAlchemy 2 e
Alembic.

Organização por camadas, criadas quando houver o que colocar nelas:

| Camada | Responsabilidade |
| --- | --- |
| rotas | HTTP: validar entrada, chamar a regra, devolver a resposta |
| schemas | formatos de entrada e saída (Pydantic) |
| serviços | regras de negócio, sem depender de HTTP |
| modelos | tabelas (SQLAlchemy) |

- Rota não faz consulta complexa nem contém regra de negócio.
- Modelos do banco não são devolvidos direto: a resposta passa por um schema.
- O esquema do banco muda somente por migração Alembic.
- `GET /health` responde `200` com `{"status":"ok"}` e indica que a API está no ar.

## Web (`apps/web`)

React, TypeScript, Vite e Tailwind, com Vitest e Testing Library para testes. Bibliotecas
previstas, ainda não instaladas: React Router (rotas) e TanStack Query (dados do
servidor).

- O acesso à API fica concentrado em um módulo; componentes não montam URLs.
- Dados do servidor ficam no TanStack Query. Estado global próprio só com necessidade
  real.
- Enquanto uma rota não existe, o frontend usa dados simulados que seguem
  `docs/api.md`.

## Dados

- PostgreSQL 16, inclusive nos testes da API, para não haver diferença de comportamento.
- Valores monetários são inteiros em centavos
  ([ADR 0001](adr/0001-dinheiro-em-centavos.md)).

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
- Quem acessa um recurso precisa ter permissão sobre ele, verificada na API.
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

Para uma decisão nova, crie `docs/adr/NNNN-titulo-curto.md` com número sequencial e as
seções Status, Contexto, Decisão e Consequências. Um ADR aceito não é reescrito: um novo
o substitui.

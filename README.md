# Rachaí

Sistema para dividir contas entre amigos.

> **Estado atual:** o web tem as telas de grupos e participantes. Para elas funcionarem
> com dados reais, a API precisa ter as rotas de [docs/api.md](docs/api.md).

## Stack

| Parte | Tecnologias |
| --- | --- |
| Web (`apps/web`) | React, TypeScript, Vite, Tailwind |
| API (`apps/api`) | Python 3.12, FastAPI, pytest; previstos: SQLAlchemy, Alembic |
| Banco | PostgreSQL 16 |
| Infra | Docker Compose, GitHub Actions |

## Como rodar

Você precisa de Git e Docker com Docker Compose.

```bash
git clone https://github.com/lumen-labs-ai/rachai.git
cd rachai
docker compose up --build
```

| Serviço | Endereço |
| --- | --- |
| Web | <http://localhost:5173> |
| API | <http://localhost:8000> |
| Saúde da API | <http://localhost:8000/health> responde `200` com `{"status":"ok"}` |
| PostgreSQL | `localhost:5432` |

Os valores padrão já funcionam em desenvolvimento. Para mudar algum, copie
`.env.example` para `.env` e edite a cópia, que não é versionada.

Para parar, use `Ctrl+C` e depois `docker compose down`.

### Web com dados simulados

Para ver as telas sem a API, com Node 22.22 ou mais novo:

```bash
cd apps/web
npm ci
npm run dev:mock
```

Abra <http://localhost:5173>. Os dados são simulados conforme o contrato e ficam
salvos só no navegador. A tela mostra um aviso enquanto esse modo está ligado.

## Testes e lint

```bash
# API
docker compose run --rm api ruff check .
docker compose run --rm api ruff format --check .
docker compose run --rm api pytest

# Web
docker compose run --rm web npm run lint
docker compose run --rm web npm run test
docker compose run --rm web npm run build
```

## Documentação

- [Arquitetura](docs/ARCHITECTURE.md)
- [Contrato da API](docs/api.md)
- [Decisões de arquitetura (ADRs)](docs/adr/)
- [Como contribuir (AGENTS.md)](AGENTS.md)

## Contribuindo

Abra uma issue pelo template, trabalhe em uma branch e envie um pull request. O fluxo
completo está no [AGENTS.md](AGENTS.md). Este repositório é público: não inclua segredos
nem dados pessoais.

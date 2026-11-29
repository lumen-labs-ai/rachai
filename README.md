# Rachaí

Sistema para dividir contas entre amigos.

> **Estado atual:** a API cria e lista grupos, participantes e despesas divididas em
> partes iguais, edita e exclui despesas, calcula os saldos, registra pagamentos e deixa o
> dono renomear e excluir grupos e participantes. Ela exige uma conta, e cada grupo só
> aparece para o dono e os membros. O acesso é por HTTP: use somente neste
> computador ou em rede de confiança, com contas e dados fictícios
> ([ADR 0008](docs/adr/0008-autenticacao-com-sessao.md)).

## Stack

| Parte | Tecnologias |
| --- | --- |
| Web (`apps/web`) | React, TypeScript, Vite, Tailwind |
| API (`apps/api`) | Python 3.12, FastAPI, SQLAlchemy 2, Alembic, pytest |
| Banco | PostgreSQL 16 |
| Infra | Docker Compose, GitHub Actions |

## Como rodar

Você precisa de Git e Docker com Docker Compose.

```bash
git clone https://github.com/lumen-labs-ai/rachai.git
cd rachai
docker compose run --rm --build api alembic upgrade head
docker compose up --build
```

O primeiro comando do Docker cria as tabelas no banco. Rode-o de novo sempre que houver
migração nova; repetir não apaga dados.

| Serviço | Endereço |
| --- | --- |
| Web | <http://localhost:5173> |
| API | <http://localhost:8000> |
| Saúde da API | <http://localhost:8000/health> responde `200` com `{"status":"ok"}` |
| PostgreSQL | `localhost:5432` |

Os valores padrão já funcionam em desenvolvimento. Para mudar algum, copie
`.env.example` para `.env` e edite a cópia, que não é versionada.

Para parar, use `Ctrl+C` e depois `docker compose down`.

### Contas e grupos anteriores ao login

Crie uma conta pela tela ou por `POST /auth/register`. Grupos criados antes do login ficam
sem dono: nada é apagado, mas ninguém os vê. Quem administra o computador pode atribuí-los
a uma conta já cadastrada, com os serviços no ar:

```bash
docker compose exec api python -m app.assign_groups --email conta@exemplo.com
```

O comando torna a conta dona de todos os grupos sem dono (ou de um só, com `--group-id`),
não altera grupo que já tem dono e não apaga nada. Ele é executado somente à mão; sobre os
dados do dono do projeto, só com a aprovação dele
([detalhes](docs/api.md#grupos-anteriores-ao-login)).

### Web com dados simulados

Para ver as telas sem a API, com Node 22.22 ou mais novo:

```bash
cd apps/web
npm ci
npm run dev:mock
```

Abra <http://localhost:5173> e crie uma conta fictícia. Os dados são simulados conforme o
contrato e ficam salvos só no navegador. A tela mostra um aviso enquanto esse modo está
ligado.

## Testes e lint

```bash
# API (os testes usam um banco separado, com o final `_test`, criado por eles)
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

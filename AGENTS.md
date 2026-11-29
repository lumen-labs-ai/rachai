# AGENTS.md

Instruções para quem trabalha neste repositório, pessoas ou agentes de IA.
Leia também [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) e [docs/api.md](docs/api.md).

## O projeto

Rachaí é um sistema para dividir contas entre amigos.

- `apps/web`: React, TypeScript, Tailwind, Vite
- `apps/api`: Python 3.12, FastAPI, SQLAlchemy 2, Alembic, pytest
- Banco: PostgreSQL 16
- Infra: Docker Compose e GitHub Actions

## Regras que valem sempre

- O repositório é **público**. Nada de segredos, tokens, senhas ou dados pessoais em
  código, commits, issues, PRs, logs ou capturas de tela. Use variáveis de ambiente e
  `.env.example` com valores de exemplo.
- Antes do primeiro commit, confira `git config user.name` e `git config user.email`.
  O e-mail do commit fica público: use o endereço `noreply` da conta do GitHub.
- Nunca faça push direto na `main`. Somente a CEO faz merge, nas condições de
  [Merge na `main`](#merge-na-main). Ninguém mais mescla.
- Dinheiro é sempre inteiro em centavos, nunca float
  ([ADR 0001](docs/adr/0001-dinheiro-em-centavos.md)).
- Senhas são sempre armazenadas com hash. Toda entrada é validada na API.
- Prefira o simples. Microsserviços, filas e cache só com necessidade real e um ADR.
- Exigem aprovação do dono do projeto: deploy, publicação, conta, domínio, serviço pago,
  apagar dados e mudar configurações (do repositório, inclusive a proteção da `main`, da
  organização ou de serviços).

## Papéis

| Papel | Responsável | Área |
| --- | --- | --- |
| CEO | Helena | objetivos e entregas |
| PM | Bruno | issues e dúvidas de produto |
| Tech Lead | Marina | arquitetura, contratos, ADRs, revisão técnica |
| Backend | Kai | `apps/api` |
| Frontend | Lia | `apps/web` |
| DevOps | Otto | `infra/`, Docker, `.github/workflows` |
| QA | Rita | verificação dos PRs |

## Fluxo de trabalho

1. O PM abre a issue pelo template. Uma issue cabe em um PR. Funcionalidade com API e
   tela vira duas issues (a de frontend depende da de backend).
2. Se a funcionalidade tem API, a Tech Lead define o contrato em `docs/api.md` antes da
   implementação.
3. A Tech Lead revisa a clareza técnica e distribui a issue.
4. Uma issue por vez. Atualize a `main` e crie a branch `feat/<numero>-<nome>` ou
   `fix/<numero>-<nome>`. Tarefa sem issue usa um prefixo que descreva o tipo, como
   `docs/<nome>`.
5. Commits no padrão [Conventional Commits](https://www.conventionalcommits.org/pt-br/).
6. Rode lint, testes e build. Só abra o PR se tudo passar.
7. Abra o PR pelo template, com `Closes #<numero>` quando houver issue. Mudança de tela
   leva uma captura.
8. A QA verifica. A Tech Lead revisa arquitetura, segurança, nomes e testes.
9. Reprovado: o autor corrige na mesma branch.
10. Aprovado: a CEO faz o merge, se o PR cumprir as condições abaixo.

O time conduz a sprint até a entrega ficar pronta para a revisão do dono do projeto.

## Merge na `main`

Somente a CEO (Helena) faz o merge, e só de um PR que cumpra todas as condições:

- **QA aprovado no commit atual:** o comentário "QA aprovado" se refere ao último commit do
  PR. Commit novo depois da aprovação exige nova verificação, mesmo que a label continue no
  PR.
- **CI verde** nesse mesmo commit.
- **Sem conflito** com a `main`.

A proteção da `main` não é contornada: nada de privilégio de administrador para pular
regras, push forçado ou desligar regra ou verificação. Se faltar uma condição, o PR não é
mesclado.

## Comandos

```bash
docker compose up --build

# API
docker compose run --rm api alembic upgrade head
docker compose run --rm api ruff check .
docker compose run --rm api ruff format --check .
docker compose run --rm api pytest

# Web
docker compose run --rm web npm run lint
docker compose run --rm web npm run test
docker compose run --rm web npm run build
```

## Convenções de código

- Identificadores de código e nomes de campos da API em inglês. Documentação, textos de
  tela, issues e PRs em português do Brasil.
- Mudança no banco sempre com migração Alembic. Não edite migração que já está na `main`.
- Regra nova e rota nova têm teste de sucesso e de erro.
- No frontend, trate carregando, erro e lista vazia; campos com label; layout pensado
  primeiro para celular.
- Mudou uma rota, payload ou erro: atualize `docs/api.md` no mesmo PR.
- Decisão de arquitetura: um arquivo novo em `docs/adr/`.

## Pronto significa

- Critérios de aceite atendidos.
- CI verde.
- Documentação atualizada.
- Sem segredos nem dados pessoais.
- Aprovado pela QA.

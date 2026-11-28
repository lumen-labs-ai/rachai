# ADR 0002: Persistência com SQLAlchemy 2, psycopg 3 e Alembic

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

Grupos e participantes são os primeiros dados salvos. Ainda não há biblioteca de banco
instalada. O Compose e o CI definem `DATABASE_URL` no formato `postgresql://...`.

## Decisão

- **SQLAlchemy 2 síncrono**, com modelos tipados (`Mapped`, `mapped_column`). Rotas que
  acessam o banco são funções `def`, que o FastAPI executa em threads. Sem `async`.
- **psycopg 3** como driver. A API troca o prefixo `postgresql://` por
  `postgresql+psycopg://` ao ler `DATABASE_URL`; Compose e CI não mudam.
- **Alembic** para todo o esquema. A API não usa `create_all`.
- Uma sessão por requisição; o serviço faz o `commit`.
- **Chaves primárias UUID v4**, geradas pela API.
- **Unicidade garantida pelo banco**, não só por uma consulta antes de inserir: a violação
  do índice é convertida no erro do contrato.
- **Migrações na subida local:** `alembic upgrade head` roda antes de a API iniciar.
- **Testes** usam PostgreSQL em um banco separado, com o nome do banco de `DATABASE_URL`
  mais `_test`. Os testes criam esse banco se faltar e o preparam com as migrações. Nunca
  apagam nem alteram o banco de desenvolvimento.

## Consequências

- Código mais simples de ler e testar que a versão assíncrona, suficiente para o volume
  esperado.
- IDs não revelam quantos registros existem e não precisarão mudar de tipo no futuro. Eles
  não substituem controle de acesso.
- A subida com migração exige ajuste no `docker-compose.yml` ou no Dockerfile, que são da
  área de infra. Enquanto ele não existir, rode
  `docker compose run --rm api alembic upgrade head`.
- Os testes não exigem mudança no CI.

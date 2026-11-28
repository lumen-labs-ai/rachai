# ADR 0003: Grupos sem login, somente para uso local

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

A primeira funcionalidade (criar grupos e adicionar participantes) não terá login, por
decisão de produto. Sem identidade, a API não tem como saber quem pode ver ou alterar um
grupo.

## Decisão

As rotas de grupos e participantes são abertas. O Rachaí, nesse estado, é usado **somente
em ambiente local, com dados fictícios**, e não é publicado na internet.

## Consequências

- **Qualquer pessoa com acesso à API vê todos os grupos e os nomes dos participantes, e
  pode criar outros**, sem limite.
- Isso inclui outras máquinas da mesma rede: hoje o Docker Compose publica as portas da
  web, da API e do banco em todas as interfaces, e o banco usa uma senha de
  desenvolvimento conhecida.
- CORS só restringe páginas no navegador. Não impede chamadas diretas à API.
- IDs UUID não protegem os dados, porque a lista de grupos é aberta.
- Antes de qualquer publicação ou uso com dados reais, são obrigatórios autenticação,
  controle de acesso por grupo e limite de requisições, em um novo ADR que substitua este.
- Grupos criados agora não têm dono; o ADR de autenticação precisa dizer o que fazer com
  eles.

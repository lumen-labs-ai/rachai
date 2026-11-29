# ADR 0006: Edição e exclusão de despesas com versão

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

Despesas passam a ser editadas e excluídas. Duas pessoas podem mudar a mesma despesa a
partir de telas desatualizadas, e o grupo pode ter ganhado participantes depois que ela
foi lançada.

## Decisão

- Cada despesa tem uma `version` inteira. Editar e excluir exigem a versão que a tela viu;
  se não for a atual, a API responde `409` e nada muda.
- A conferência é feita com a linha bloqueada (`SELECT ... FOR UPDATE`).
- A edição é um `PUT` com os dados da despesa. Sem `split_between_ids`, a divisão continua
  com as mesmas pessoas: ninguém entra sem ser citado.
- A exclusão é definitiva, sem registro do que foi apagado.

Este ADR muda um ponto do [ADR 0004](0004-despesas-e-divisao.md): as partes passam a ser
calculadas na criação **e a cada edição**, pela mesma regra. O resto continua valendo, e a
leitura segue sem recalcular.

## Consequências

- Nenhuma mudança é perdida em silêncio; quem chega depois precisa recarregar e refazer.
- `split_between_ids` ausente tem sentidos diferentes: na criação, todos os participantes
  do momento; na edição, as pessoas atuais da despesa.
- Uma despesa dividida por mais de 500 pessoas pode ser editada mantendo a divisão, mas
  uma lista nova continua limitada a 500.
- Não há como desfazer nem saber quem mudou: sem login, a API não identifica as pessoas, e
  qualquer um com acesso a ela pode excluir ([ADR 0003](0003-sem-login.md)).

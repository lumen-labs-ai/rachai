# ADR 0011: Editar e excluir grupos e participantes

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

O dono precisa corrigir nomes e excluir grupos e participantes, que podem ter despesas e
pagamentos ligados a eles.

## Decisão

- Só o dono edita e exclui.
- Excluir grupo é **lógico** (`deleted_at`): some para todos, e os dados ficam.
- Participante só é apagado quando nenhuma despesa, parte ou pagamento o cita, inclusive
  pagamento desfeito.
- Escritas no grupo bloqueiam a linha dele, para essas conferências valerem com acessos
  simultâneos.

## Consequências

- Excluir um grupo por engano não perde dados, mas recuperar exige mexer no banco. Os dados
  excluídos continuam ocupando espaço e contendo nomes; apagá-los de vez será outra
  decisão, com aprovação do dono do projeto.
- Despesas nunca ficam sem pagador ou sem parte.
- Quem já esteve em um pagamento não sai mais da lista de participantes.
- Escritas do mesmo grupo passam a esperar umas pelas outras em alguns casos, o que é
  irrelevante no tamanho de uso previsto.

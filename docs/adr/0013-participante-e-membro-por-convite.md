# ADR 0013: Participante e membro são a mesma pessoa, que entra por convite

- **Status:** aceito
- **Data:** 2026-11-30

## Contexto

Existiam duas coisas: o participante (um nome na divisão) e o membro (uma conta com
acesso). O dono do projeto não vê diferença entre elas e decidiu: a pessoa só participa do
grupo quando o líder a convida, e só aparece no grupo e nas despesas depois de aceitar. O
líder envia o link pelo próprio WhatsApp, sem serviço pago.

## Decisão

- O participante passa a ser o próprio vínculo da conta com o grupo: `user_id`, `role` e
  `removed_at`. Quem cria o grupo é o líder e primeiro participante.
- A única entrada é o convite: token de 256 bits, guardado só como SHA-256, de uso único,
  válido por 7 dias, **preso ao telefone convidado** e revogável.
- O link leva o token depois do `#`, e a tela o envia no corpo da requisição: ele não
  aparece em registros de acesso.
- A tela copia a mensagem com o link em um toque, e o botão do WhatsApp abre só a
  conversa (`wa.me/<telefone>`), sem texto. O líder cola e envia.
- Quem é removido perde o acesso. Sem nenhum uso, o participante é apagado, como já
  permitia o ADR 0011 desde a Sprint 4, agora também quando a própria pessoa sai; com
  despesa ou pagamento, fica inativo, mantém histórico e saldo e pode quitar dívidas, mas não entra em
  despesa nova.

Descartados: manter as duas tabelas ligadas, porque exigiria mantê-las sempre de acordo;
convite sem telefone, porque um link encaminhado serviria a qualquer pessoa; bloquear a
remoção de quem tem saldo, porque o líder ficaria sem como tirar o acesso; preencher a
mensagem em `wa.me/<telefone>?text=`, porque o token iria no endereço enviado ao servidor
do WhatsApp.

Este ADR substitui o [ADR 0009](0009-acesso-por-grupo.md) quanto a membros, entrada e
separação entre conta e participante, e o [ADR 0011](0011-editar-e-excluir-grupos-e-participantes.md)
quanto à exclusão de participante em uso. Continuam valendo o `404` para quem não tem
acesso, o líder único e a exclusão lógica de grupo.

## Consequências

- Um só conceito na tela e na API.
- Ninguém mais é incluído na divisão sem ter conta e aceitar, nem quem não usa o Rachaí.
- Quem sai com dívida deixa de vê-la; o grupo continua vendo.
- O líder precisa saber o telefone de quem convida e conferir que digitou certo.
- Enviar pede um passo a mais: colar a mensagem na conversa.
- O link vai dentro da mensagem do WhatsApp e fica na conversa. Obtê-lo não basta para
  entrar: falta uma conta com o telefone convidado, que não é verificado
  ([ADR 0014](0014-telefone-como-identificador.md)).
- A área de transferência guarda a mensagem com o link até outra cópia.
- O link só funciona para quem alcança o computador do Rachaí
  ([plano de HTTPS](../plano-https-e-copias.md)).

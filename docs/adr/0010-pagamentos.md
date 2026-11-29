# ADR 0010: Pagamentos registrados e desfeitos sem apagar

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

As pessoas precisam marcar uma dívida como paga, e poder desfazer. O Rachaí não movimenta
dinheiro. Os saldos são calculados na leitura ([ADR 0005](0005-saldos-e-transferencias.md)).

## Decisão

- Um pagamento é um registro próprio: quem pagou, quem recebeu e quanto, em centavos.
- O saldo passa a ser `pago - parte + enviado - recebido`, o que muda a fórmula do ADR
  0005. O resto daquele ADR continua valendo.
- O valor é limitado ao que quem paga deve e ao que quem recebe tem a receber, conferido
  com o grupo bloqueado.
- Desfazer preenche `canceled_at`; nada é apagado, e repetir não muda nada.

## Consequências

- A soma dos saldos continua zero.
- Fica o histórico do que foi registrado e desfeito, mas não de quem fez.
- O limite impede marcar duas vezes a mesma quitação total, mas não dois pagamentos
  parciais que caibam na dívida.
- Mudar ou excluir despesas depois pode inverter saldos; o pagamento permanece.
- Qualquer membro registra e desfaz pagamentos, inclusive de outras pessoas.

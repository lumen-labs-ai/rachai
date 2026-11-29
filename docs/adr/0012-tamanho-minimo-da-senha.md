# ADR 0012: Senha de 5 a 128 caracteres para o uso local

- **Status:** aceito
- **Data:** 2026-11-29

## Contexto

O [ADR 0008](0008-autenticacao-com-sessao.md) definiu senha de 15 a 128 caracteres,
seguindo o NIST SP 800-63B-4 para senha usada como único fator. O dono do projeto decidiu
que, para o uso local, 15 caracteres são demais e a senha não precisa ser complexa.

## Decisão

- A senha do cadastro tem de **5 a 128** caracteres (code points), depois de normalizada em
  Unicode NFC.
- Não há exigência de maiúscula, número ou símbolo.

Este ADR substitui **somente a regra de tamanho da senha** do ADR 0008. O restante dele
continua valendo: hash Argon2id com os mesmos parâmetros, sessão, conferência de origem e
limites de tentativas. As demais regras da senha no
[contrato](../api.md#contas) também não mudam.

## Consequências

- Contas já criadas continuam entrando com a senha que têm.
- Senhas curtas são muito mais fáceis de adivinhar, e sem lista de bloqueio uma como
  `12345` é aceita. O limite de tentativas freia quem testa pela API, mas não quem tiver uma
  cópia do banco: o Argon2id encarece cada tentativa, e isso não basta para senhas de poucos
  caracteres.
- No modo celular, o HTTP continua expondo a senha na rede. Use uma senha que não serve em
  nenhum outro lugar.
- **A regra precisa ser revista antes de publicar o Rachaí ou de usar dados reais.** O NIST
  pede ao menos 15 caracteres para senha como único fator e a recusa de senhas comuns ou
  vazadas ([issue #63](https://github.com/lumen-labs-ai/rachai/issues/63)). A revisão será
  um novo ADR.

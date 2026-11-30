# ADR 0015: Senha de 8 a 128 com lista de comuns, troca e código de recuperação

- **Status:** aceito
- **Data:** 2026-11-30

## Contexto

O [ADR 0012](0012-tamanho-minimo-da-senha.md) aceitou 5 caracteres e pediu revisão. O dono
do projeto decidiu: mínimo 8, senhas comuns bloqueadas, sem regra de composição, troca de
senha e recuperação por um código guardado no cadastro.

## Decisão

- Senha de 8 a 128 caracteres; hash Argon2id como antes.
- **Lista local de senhas comuns**, sem serviço externo:
  - base: `Passwords/Common-Credentials/xato-net-10-million-passwords-100000.txt` do
    [SecLists](https://github.com/danielmiessler/SecLists) (licença MIT), no commit
    `fb1b90a8ca111e6936027c777edf25624d3e03a9`, SHA-256 do arquivo
    `1472aafa2561df5e3293aee252aee3ca660c12b399a283cf808bb01b39be388b`;
  - guardam-se somente as entradas de 8 caracteres ou mais, em NFC e `casefold`, sem
    repetição: cerca de 38 mil linhas e 355 KB;
  - um arquivo próprio acrescenta senhas comuns em português e do projeto, ao menos
    `brasil123`, `mudar123`, `senha1234`, `rachai123` e `rachai2026`;
  - o aviso de direitos e a licença MIT vão junto no repositório.
- Também é recusada a senha igual ao próprio telefone.
- **Código de recuperação:** 100 bits aleatórios, mostrado uma vez, guardado como SHA-256,
  de uso único; recuperar gera outro. Um código longo e aleatório dispensa hash lento.
- Trocar ou recuperar a senha encerra todas as sessões e abre uma nova.
- Limites de tentativas para senha atual errada e para recuperação.

Descartados: código curto (10 caracteres, cerca de 50 bits), que poderia ser descoberto por
tentativas a partir de uma cópia do banco; recuperação pelo líder do grupo, que daria a ele
o controle da conta alheia; a lista de 100 mil do NCSC, maior, porque a origem do arquivo
não está documentada no repositório.

Este ADR substitui o [ADR 0012](0012-tamanho-minimo-da-senha.md) e, no
[ADR 0008](0008-autenticacao-com-sessao.md), a ausência de troca e de recuperação.

## Consequências

- Contas novas e atualizadas deixam de aceitar senhas muito fracas.
- A lista é fixa: senhas comuns fora dela passam. Atualizá-la é um PR.
- Quem perde a senha e o código perde a conta, e um grupo pode ficar sem líder ativo.
- **8 caracteres ainda ficam abaixo dos 15 que o NIST pede** para senha como único fator.
  Rever antes de publicar.

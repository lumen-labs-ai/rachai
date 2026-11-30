# ADR 0014: Telefone no lugar do e-mail, sem verificação

- **Status:** aceito
- **Data:** 2026-11-30

## Contexto

O convite passa a ir pelo WhatsApp, e o dono do projeto preferiu telefone a e-mail. Não há
verba para SMS ou para a API paga do WhatsApp.

## Decisão

- A conta tem nome, telefone em E.164 (único) e senha. O login é por telefone.
- Não há verificação do número. Aceitar um convite preso a ele grava
  `phone_confirmed_at`, que registra o fato e **não prova a posse**. Nenhuma permissão
  depende desse campo.
- O telefone só aparece para a própria conta e, no convite pendente, para o líder. Nunca em
  log nem no caminho ou na consulta de uma rota do Rachaí. A exceção é o link `wa.me` que
  o líder abre, com o telefone e nada mais.
- Login e recuperação respondem igual para telefone sem conta. O cadastro revela se o
  número tem conta, com limite de tentativas. Criar convite não revela.
- O e-mail das contas antigas fica guardado e não serve mais para entrar depois da
  atualização.

Este ADR substitui, no [ADR 0008](0008-autenticacao-com-sessao.md), o e-mail como
identificador. Sessão, cookie, origem e hash continuam.

## Consequências

- O cadastro e a atualização de conta revelam se um número tem conta (`phone_taken`).
  Sem envio de mensagens não há como evitar; é um risco que o dono do projeto precisa
  aceitar.
- Alguém pode cadastrar o número de outra pessoa antes dela. Quem for dono do número não
  consegue se cadastrar, e a correção exige mexer no banco, com a aprovação do dono do
  projeto.
- Número reciclado por uma operadora continua ligado à conta antiga.
- Não há troca de telefone.
- Telefone é dado pessoal: aumenta o cuidado com cópias de segurança e impede publicar sem
  HTTPS e sem rever estas regras.

# ADR 0008: Login com e-mail, senha e sessão em cookie

- **Status:** aceito
- **Data:** 2026-11-28

## Contexto

Cada pessoa passa a ter conta para ver e lançar nos grupos que são dela. O dono do projeto
decidiu: e-mail e senha, sem serviço externo, sem recuperação de senha por enquanto. A web
e a API rodam em portas diferentes do mesmo computador, em HTTP.

## Decisão

- **Senha:** de 15 a 128 caracteres, sem regra de composição, guardada com Argon2id (19 MiB,
  2 iterações, paralelismo 1, o mínimo recomendado pela OWASP). Os 15 caracteres seguem o
  NIST SP 800-63B-4 para senha como único fator.
- **Sessão no servidor:** token aleatório de 256 bits em cookie `HttpOnly` e
  `SameSite=Lax`; no banco, só o SHA-256. Vale 7 dias fixos.
- **Contra CSRF:** `SameSite=Lax`, corpo somente em JSON e conferência do cabeçalho
  `Origin` nas requisições que mudam dados. CORS com cookies só para origens listadas.
- **Contra tentativa e erro:** limites por e-mail e IP, por IP e por conta, na memória da
  API.
- **Enumeração:** login com resposta e custo iguais para e-mail inexistente e senha errada.
  Cadastro e adição de membro revelam se a conta existe.

Descartados: token assinado (JWT), porque sair exigiria uma lista de bloqueio e haveria uma
chave secreta para guardar; token no `localStorage`, porque qualquer script da página o
leria.

## Consequências

- Sair e vencer valem de verdade, porque a sessão está no banco. Cada requisição com sessão
  faz uma consulta a mais.
- Sem confirmação de e-mail, alguém pode registrar o e-mail de outra pessoa e ser
  adicionado a um grupo no lugar dela.
- Sem troca nem recuperação de senha, conta com senha esquecida ou vazada não tem conserto
  pela aplicação.
- Não há lista de senhas comuns bloqueadas, que o NIST também pede.
- O limite em memória zera ao reiniciar e só serve para um processo. Pode ser usado para
  travar de propósito o login de alguém que venha do mesmo IP.
- Cookies não são separados por porta: outro serviço no mesmo endereço recebe o cookie.
- **Em HTTP, senha e cookie trafegam legíveis.** No modo celular, usar só em rede de
  confiança, com contas e dados fictícios e senha exclusiva.
- Este ADR substitui o [ADR 0003](0003-sem-login.md) no que trata de login. A restrição de
  uso somente local **continua**: antes de publicar ou usar dados reais faltam HTTPS,
  confirmação de e-mail, troca e recuperação de senha, bloqueio de senhas comuns e limite
  geral de requisições, em novo ADR.

# Plano: conexão segura (HTTPS) e cópias de segurança

É um **plano**. Nada aqui foi instalado, criado, publicado ou executado sobre dados reais.
Cada passo que instala, cria conta, muda configuração ou publica exige a aprovação do dono
do projeto. Informações do Tailscale conferidas nas páginas oficiais em 2026-11-30; planos e
limites mudam, confira de novo antes de executar.

## HTTPS

Hoje o Rachaí usa HTTP: no modo celular, senha e cookie podem ser lidos por quem estiver na
rede. Além disso, o link de convite só abre para quem alcança o computador.

| Opção | Custo | Esforço | Protege | Não protege |
| --- | --- | --- | --- | --- |
| HTTP na rede local (atual) | nenhum | nenhum | nada em trânsito | senha, cookie, convite e dados na rede |
| **Tailscale Serve** | nenhum, no plano pessoal e dentro dos limites | médio | o trânsito, e o acesso fica restrito à rede privada | falhas do próprio app; quem usa o computador |
| Tailscale Funnel | nenhum anunciado | médio, mais o preparo para publicar | o trânsito | **abre o Rachaí a qualquer pessoa na internet** |
| Certificado público e domínio próprio | domínio pago por ano; servidor ou porta aberta em casa | alto | o trânsito | tudo o que a publicação expõe |

### O que dá para fazer de graça com o Tailscale

Sim, dá para usar de graça, para uso pessoal e **não comercial**
([preços](https://tailscale.com/pricing)): até **6 usuários**, aparelhos de usuários
ilimitados e até 50 recursos marcados (*tagged*).

| | [Serve](https://tailscale.com/kb/1312/serve) | [Funnel](https://tailscale.com/kb/1223/funnel) |
| --- | --- | --- |
| Quem acessa | aparelhos da sua rede privada (*tailnet*), conforme as regras de acesso | qualquer pessoa na internet, mesmo sem Tailscale |
| HTTPS | sim, com certificados ativados na rede | sim; exige MagicDNS, HTTPS e permissão na política |
| Endereço | `máquina.rede.ts.net` | o mesmo, público |
| Portas | à escolha | só 443, 8443 e 10000 |
| Identidade de quem acessa | cabeçalhos com o usuário do Tailscale | não há |
| Outros | | em beta, com limite de banda não informado; disponível em todos os planos |

A página de preços não cita o Serve pelo nome; a documentação dele não menciona plano pago.

- **Os amigos precisam instalar o Tailscale e ter conta.** Ou entram na sua rede (contam nos
  6 usuários: você e mais 5), ou recebem o
  [compartilhamento da máquina](https://tailscale.com/kb/1084/sharing), disponível em todos
  os planos, que exige que a pessoa administre uma rede própria. A documentação não diz se
  quem recebe um compartilhamento conta nos 6, nem confirma expressamente o Serve para ele:
  teste com uma pessoa antes.
- **Os nomes da máquina e da rede ficam públicos** no registro de certificados
  ([documentação](https://tailscale.com/kb/1153/enabling-https)). Use um nome sem dados
  pessoais.
- O computador precisa estar ligado, com o Rachaí no ar.

### Recomendação

**Tailscale Serve**, quando o dono quiser que os amigos acessem. Não usar Funnel: o Rachaí
não está pronto para a internet (telefone sem verificação, senha de 8, limite de tentativas
na memória, sem limite geral de requisições). Enquanto isso, só contas e dados fictícios na
rede de casa.

Decisão que cabe ao Paulo: adotar o Tailscale (criar conta, instalar no computador e pedir
que cada pessoa instale) ou continuar só local.

### Onde o HTTPS fica

**Fora do Docker Compose.** O programa do Tailscale roda no próprio computador e encaminha
para as portas que o Compose já publica só em `127.0.0.1`. Não entra um serviço
intermediário no Compose, e portas, rede e firewall não mudam. Quando a decisão for tomada,
o Compose ganha apenas um arquivo adicional, separado como o do modo celular, com a web
compilada e as variáveis abaixo. Até lá, nada no Compose muda por causa deste plano.

### O que muda no Rachaí antes de ligar

1. Servir a **versão compilada** da web, e não o servidor de desenvolvimento do Vite.
2. Publicar web e API com o mesmo nome em duas portas (por exemplo, 443 e 8443), mantendo
   o Compose só em `127.0.0.1`. A documentação mostra a opção `--https=<porta>`; o uso de
   duas ao mesmo tempo precisa ser testado.
3. Configurar `SESSION_COOKIE_SECURE=true` (o cookie passa a ir somente por HTTPS),
   `CORS_ORIGINS` com o endereço `https` da web e `VITE_API_URL` com o da API.
4. Ajustar os limites por IP: atrás do Serve, todos chegam pelo mesmo endereço. O
   [código do Serve](https://github.com/tailscale/tailscale/blob/main/ipn/ipnlocal/serve.go)
   envia `X-Forwarded-For`, que a documentação não cita; a API só pode confiar nele vindo do
   próprio intermediário, o que precisa de desenho e teste no Docker.
5. `/docs` sem arquivos externos ou desligado.
6. Atualizar `infra/README.md`.

Para desfazer, desligue o Serve em cada porta (opção `off`) e volte as variáveis.

## Cópias de segurança

O banco guarda nomes, telefones, hashes de senha e de código e todas as contas. O volume do
Docker **não é cópia**: `docker compose down -v` o apaga. O código está no Git e fica fora
da cópia.

Implementação ([issue #74](https://github.com/lumen-labs-ai/rachai/issues/74),
[PR #75](https://github.com/lumen-labs-ai/rachai/pull/75)): `infra/backup-banco.ps1` e
`infra/restaurar-banco.ps1`, sem dependência nova. O uso fica em `infra/README.md`, que
chega com o mesmo PR.

| Ponto | Plano |
| --- | --- |
| O quê | o banco inteiro, com `pg_dump` no formato próprio (`-Fc`), de dentro do serviço `db` |
| Conferência | o arquivo é gravado no container, lido com `pg_restore --list` e só então copiado; o redirecionamento do Windows PowerShell estragaria um arquivo binário |
| Nome e lugar | data e hora no nome, em `%USERPROFILE%\rachai-backups`, **fora do repositório**; `backups/` e `*.dump` também ficam no `.gitignore`; o script não sobrescreve arquivo |
| Quando | à mão, **antes de toda atualização** e uma vez por semana de uso |
| Quanto guardar | as 7 mais recentes e uma por semana do último mês; o script não apaga cópias: a limpeza é manual |
| Segunda cópia | em um disco externo, cifrada. A ferramenta para cifrar, a nuvem ou o agendamento mudam o computador ou criam conta: pedem aprovação e não fazem parte da #74 |
| Restaurar | por padrão, em um banco **novo**, sem apagar nada; sobrescrever um banco existente exige `-SobrescreverBanco` e é irreversível |
| Usar o banco restaurado | apontar `POSTGRES_DB` para ele e recriar o serviço |
| Teste | com dados fictícios, em projeto próprio: copiar, restaurar, comparar contagens, um registro e os saldos, e provar que sem a opção explícita nada é sobrescrito; repetir quando o esquema mudar |

Restaurar uma cópia antiga traz de volta sessões, convites e senhas daquele momento: depois
de restaurar, apague as sessões e revogue os convites pendentes, com a aprovação do dono.

Nenhum comando de cópia ou restauração roda sobre os dados do dono do projeto sem a
aprovação dele.

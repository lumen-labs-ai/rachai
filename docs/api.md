# Contrato da API

Fonte da verdade para rotas, payloads e erros. O contrato de uma funcionalidade é escrito
aqui antes da implementação.

| Rota | Situação |
| --- | --- |
| `GET /health` | implementada |
| [`POST /auth/register`](#post-authregister) | implementada; **muda** na Sprint 5 |
| [`POST /auth/login`](#post-authlogin) | implementada; **muda** na Sprint 5 |
| [`POST /auth/logout`](#post-authlogout) | implementada |
| [`GET /auth/me`](#get-authme) | implementada; **muda** na Sprint 5 |
| [`POST /auth/password`](#post-authpassword) | contrato, ainda não implementada |
| [`POST /auth/recover`](#post-authrecover) | contrato, ainda não implementada |
| [`POST /auth/recovery-code`](#post-authrecovery-code) | contrato, ainda não implementada |
| [`POST /auth/migrate`](#post-authmigrate) | contrato, ainda não implementada |
| [`POST /groups`](#post-groups) | implementada; **muda** na Sprint 5 |
| [`GET /groups`](#get-groups) | implementada; **muda** na Sprint 5 |
| [`PUT /groups/{group_id}`](#put-groupsgroup_id) | implementada |
| [`DELETE /groups/{group_id}`](#delete-groupsgroup_id) | implementada |
| [`GET /groups/{group_id}/invites`](#get-groupsgroup_idinvites) | contrato, ainda não implementada |
| [`POST /groups/{group_id}/invites`](#post-groupsgroup_idinvites) | contrato, ainda não implementada |
| [`DELETE /groups/{group_id}/invites/{invite_id}`](#delete-groupsgroup_idinvitesinvite_id) | contrato, ainda não implementada |
| [`POST /invites/preview`](#post-invitespreview) | contrato, ainda não implementada |
| [`POST /invites/accept`](#post-invitesaccept) | contrato, ainda não implementada |
| [`GET /claims`](#get-claims) | contrato, ainda não implementada |
| [`POST /claims/{group_id}`](#post-claimsgroup_id) | contrato, ainda não implementada |
| [`GET /groups/{group_id}/participants`](#get-groupsgroup_idparticipants) | implementada; **muda** na Sprint 5 |
| [`PUT /groups/{group_id}/participants/{participant_id}`](#put-groupsgroup_idparticipantsparticipant_id) | implementada |
| [`DELETE /groups/{group_id}/participants/{participant_id}`](#delete-groupsgroup_idparticipantsparticipant_id) | implementada; **muda** na Sprint 5 |
| [`POST /groups/{group_id}/expenses`](#post-groupsgroup_idexpenses) | implementada; **muda** na Sprint 5 |
| [`GET /groups/{group_id}/expenses`](#get-groupsgroup_idexpenses) | implementada |
| [`PUT /groups/{group_id}/expenses/{expense_id}`](#put-groupsgroup_idexpensesexpense_id) | implementada; **muda** na Sprint 5 |
| [`DELETE /groups/{group_id}/expenses/{expense_id}`](#delete-groupsgroup_idexpensesexpense_id) | implementada |
| [`GET /groups/{group_id}/balances`](#get-groupsgroup_idbalances) | implementada |
| [`GET /groups/{group_id}/payments`](#get-groupsgroup_idpayments) | implementada |
| [`POST /groups/{group_id}/payments`](#post-groupsgroup_idpayments) | implementada |
| [`POST /groups/{group_id}/payments/{payment_id}/cancel`](#post-groupsgroup_idpaymentspayment_idcancel) | implementada |

**Sprint 5.** Este contrato já descreve o resultado da sprint: login por telefone, entrada
em grupo só por convite e participante ligado à conta. Enquanto uma rota marcada não for
implementada, ela segue o contrato anterior, que está no histórico do Git. Saem, quando a
sprint for implementada, `POST /groups/{group_id}/participants` e as três rotas
`/groups/{group_id}/members`: passam a responder como rota ou método inexistente.

## Convenções

- Endereço local: `http://localhost:8000`. Sem prefixo de versão e sem barra no final.
- Corpo em JSON, com `Content-Type: application/json`. Campos em `snake_case`. Com outro
  tipo, ou sem o cabeçalho, o corpo não é lido como JSON e a resposta é `400`.
- Identificadores são UUID em texto. A API aceita letras maiúsculas ou minúsculas e
  sempre devolve minúsculas.
- Datas e horas em ISO 8601, em UTC: `2026-12-01T14:30:00Z`. Podem trazer fração de
  segundo.
- Listas vêm em `{"items": [...]}`, completas, sem paginação. Lista vazia é
  `{"items": []}`.
- Campo desconhecido no corpo é erro. Parâmetro de consulta desconhecido é ignorado.
- CORS: a API aceita `GET`, `POST`, `PUT` e `DELETE` das origens em `CORS_ORIGINS`, com
  cookies (`Access-Control-Allow-Credentials`), e expõe o cabeçalho `Retry-After`. `*`
  não é aceito em `CORS_ORIGINS`: a API não inicia.
- Toda resposta leva `Cache-Control: no-store`.
- Valores monetários são inteiros em centavos, em campos com sufixo `_cents`
  ([ADR 0001](adr/0001-dinheiro-em-centavos.md)). A moeda é sempre o real.

## Autenticação

Telefone e senha, com sessão em cookie, sem serviço externo e sem custo
([ADR 0014](adr/0014-telefone-como-identificador.md) e
[ADR 0015](adr/0015-senhas-e-recuperacao.md)). Continua valendo o uso somente local, com
contas e dados fictícios.

Sem sessão, só respondem `GET /health`, a documentação em `/docs`,
`POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `POST /auth/recover`,
`POST /auth/migrate` e `POST /invites/preview`. Todas as outras rotas respondem `401`
(`not_authenticated`).

### Contas

| Campo | Regras |
| --- | --- |
| `name` | [regras para nomes](#regras-para-nomes), até **50** |
| `phone` | texto no formato E.164: `+` e de 8 a 15 dígitos, sem zero logo após o `+`; único |
| `password` | [regras de senha](#senha) |

#### Telefone

A API tira os espaços, hífens, pontos e parênteses e exige
`^\+[1-9][0-9]{7,14}$`. Não completa código de país nem confere se o número existe. A tela
ajuda: com 10 ou 11 dígitos sem `+`, acrescenta `+55`. Os exemplos usam o DDD `00`, que não
existe.

| `phone` enviado | Resultado |
| --- | --- |
| `"+5500900000001"` | aceito |
| `"+55 (00) 90000-0001"` | aceito como `+5500900000001` |
| `"00900000001"` (sem `+`) | `400`, `invalid_format` |
| `"+05500900000001"` | `400`, `invalid_format` |
| `"+55 00 abc"` | `400`, `invalid_format` |

**O telefone não é verificado**: não há SMS nem outro envio. Abrir um convite e aceitá-lo
registra que o número foi confirmado pelo convite, mas **isso não prova a posse do
número**. Não há troca de telefone.

#### Senha

- De **8** a **128** caracteres (code points), depois de normalizada em Unicode NFC.
- Sem regra de composição. Não é aparada e aceita espaços. Só espaços é `required`;
  caractere de controle ou surrogate é `invalid_characters`.
- Recusada (`common_password`) se estiver na lista local de senhas comuns, comparando sem
  diferenciar maiúsculas (`casefold`), ou se for o próprio telefone, com ou sem `+` e com
  ou sem o código `55`.
- Vale no cadastro, na troca, na recuperação e na atualização de conta antiga. O login só
  limita o tamanho.
- Guardada somente como hash Argon2id. A API nunca devolve nem registra a senha.
- A lista e a origem estão no [ADR 0015](adr/0015-senhas-e-recuperacao.md). Ela não é
  consultada em serviço externo.
- O NIST pede ao menos 15 caracteres para senha usada como único fator
  ([SP 800-63B, 3.1.1.2](https://pages.nist.gov/800-63-4/sp800-63b/authenticators)). O
  mínimo de 8 é decisão do dono do projeto e **precisa ser revisto antes de publicar**.

| Senha, no cadastro | Resultado |
| --- | --- |
| 7 caracteres | `400`, `too_short` |
| `12345678` ou `PASSWORD` | `400`, `common_password` |
| o próprio telefone, com ou sem `+55` | `400`, `common_password` |
| 8 caracteres fora da lista | aceita |
| 129 caracteres | `400`, `too_long` |

### Código de recuperação

Sem envio de mensagens, quem esquece a senha usa um código guardado no cadastro.

- 20 caracteres aleatórios do alfabeto `0123456789ABCDEFGHJKMNPQRSTVWXYZ` (cerca de 100
  bits), mostrados como `XXXXX-XXXXX-XXXXX-XXXXX`.
- Na entrada, a API ignora espaços e hífens, aceita minúsculas e lê `I` e `L` como `1` e
  `O` como `0`.
- No banco fica só o SHA-256. O código é **mostrado uma única vez**.
- **Uso único:** recuperar a senha gera um código novo e invalida o anterior. Duas
  tentativas simultâneas com o mesmo código: só uma vale.
- Quem está logado pode gerar outro, informando a senha.
- **Quem perde a senha e o código perde a conta.** Grupo cujo líder perdeu a conta fica sem
  quem convide ou remova.

### Sessão

O cadastro, o login, a recuperação e a atualização de conta antiga criam uma sessão e
respondem com o cookie:

```text
Set-Cookie: rachai_session=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800; Secure
```

- O token é aleatório, com 256 bits. No banco fica apenas o SHA-256 dele.
- Vale **7 dias** a partir da criação, sem renovação. Depois disso, `401`.
- `Secure` vem por padrão. Só é omitido com `SESSION_COOKIE_SECURE=false`, usado no
  ambiente local em HTTP.
- Sem `Domain`: o cookie vale para o endereço que o criou.
- Cada login cria uma sessão nova e encerra a que veio no pedido. Uma conta pode ter
  sessões em vários aparelhos. Sair encerra só a sessão atual, no servidor.
- **Trocar a senha ou recuperá-la encerra todas as sessões da conta** e abre uma nova para
  quem fez o pedido.
- Cookie ausente, desconhecido, encerrado ou vencido, ou sessão de conta ainda sem telefone:
  `401` (`not_authenticated`).

A tela e a API precisam ser abertas pelo **mesmo nome de máquina**: `localhost` com
`localhost`, ou o mesmo IP com o mesmo IP. Se misturar (por exemplo, a tela em
`localhost` e a API no IP), o navegador não envia o cookie.

### Origem das requisições

Além do `SameSite`, toda requisição `POST`, `PUT` ou `DELETE` com o cabeçalho `Origin`
precisa vir de uma destas origens:

- as de `CORS_ORIGINS`;
- os endereços da própria API, em uma lista fixa no código, para a página `/docs`
  funcionar: `http://localhost:8000` e `http://127.0.0.1:8000`.

A comparação é do texto exato, e o cabeçalho `Host` não é usado. Qualquer outra origem,
inclusive `null`, recebe `403` (`origin_not_allowed`), sem efeito. Sem `Origin` (clientes
que não são navegador) a conferência não se aplica. Aberta por outro endereço, como o IP
no modo celular, a página `/docs` não consegue mudar dados. Requisições com corpo
continuam exigindo `Content-Type: application/json`.

| `Origin` em um `POST`, com `CORS_ORIGINS=http://localhost:5173` | Resultado |
| --- | --- |
| `http://localhost:5173` | segue |
| `http://localhost:8000` ou `http://127.0.0.1:8000` | segue |
| ausente | segue |
| `http://exemplo.com:8000`, mesmo com `Host: exemplo.com:8000` | `403` |
| `null` | `403` |

### Limite de tentativas

| Ação | Contagem por | Limite |
| --- | --- | --- |
| login que falha | telefone e IP juntos | 5 em 15 minutos |
| login ou atualização de conta que falha | IP | 50 em 15 minutos |
| atualização de conta antiga que falha | e-mail e IP juntos | 5 em 15 minutos |
| cadastro (toda tentativa com formato válido) | IP | 20 em 1 hora |
| recuperação que falha | telefone e IP juntos | 5 em 15 minutos |
| recuperação (toda tentativa com formato válido) | IP | 20 em 1 hora |
| senha atual errada, na troca ou ao gerar código | conta | 5 em 15 minutos |
| criar convite (toda tentativa do líder) | conta | 30 em 1 hora |
| ver ou aceitar convite inválido | IP | 30 em 15 minutos |

- Acima do limite: `429` (`too_many_attempts`), com `Retry-After` em segundos. A senha ou o
  código nem são conferidos, mesmo que estejam certos.
- A janela é móvel. Um acerto zera a contagem daquele par. Tentativas recusadas com `429`
  não contam.
- Tentativas simultâneas não passam do limite.
- A contagem fica na memória da API e zera quando ela reinicia.
- O IP é o da conexão; `X-Forwarded-For` é ignorado. No Docker Desktop, aparelhos
  diferentes podem chegar com o mesmo IP e dividir o limite por IP.

```json
{
  "error": {
    "code": "too_many_attempts",
    "message": "Muitas tentativas. Aguarde e tente de novo.",
    "fields": []
  }
}
```

### O que a API revela

- Login e recuperação: telefone sem conta, senha errada e código errado respondem igual, e a
  API faz o mesmo cálculo nos casos, para o tempo não entregar a diferença.
- Cadastro e atualização de conta (`phone_taken`) mostram se um telefone tem conta. É
  inevitável sem envio de mensagem; o limite reduz a varredura.
- Criar convite **não** revela se o telefone tem conta.
- Quem tem o link do convite vê o nome do grupo, de quem convidou e o nome escolhido para a
  pessoa, mas não o telefone.
- O telefone aparece só para a própria conta e, nos convites pendentes, para o líder. A
  lista de participantes não o traz.
- Sem verificação, **alguém pode criar conta com o número de outra pessoa**. Para usar um
  convite alheio, precisaria do link e do número, antes de o dono do número se cadastrar.
- Logs não registram telefone, senha, código, convite, token nem cookie. Nas rotas do
  Rachaí, telefone e token só viajam no corpo, nunca no caminho ou na consulta.
- A única saída do telefone em um endereço é o link `wa.me` que o líder abre, sem token
  e sem texto ([enviar o convite](#enviar-o-convite)).

### Modo celular

No modo celular o acesso é por **HTTP, sem criptografia**: senha e cookie trafegam
legíveis pela rede, e quem estiver nela pode capturá-los e usar a conta. Recomendação: usar
só em rede doméstica de confiança, **somente com contas e dados fictícios**, com senha que
não é usada em nenhum outro lugar, e desligar depois do teste. Uso real exige HTTPS: veja o
[plano](plano-https-e-copias.md).

O `docker-compose.yml` passa a definir, com o login, `SESSION_COOKIE_SECURE=false`, porque
o ambiente local é HTTP, e o modo celular, aplicado por cima dele, **herda esse valor**. Com `Secure`, o
navegador não grava o cookie em HTTP fora de `localhost`, e o login pelo IP da rede não
funcionaria. Fora desse ambiente local, vale o padrão, com `Secure`.

### Na tela

- Envie as requisições com `credentials: 'include'`. Não guarde senha, código, convite nem
  token no `localStorage`, no `sessionStorage` ou em outro lugar.
- Ao abrir, consulte `GET /auth/me`. Em qualquer `401` `not_authenticated`, vá para a tela
  de entrar e, depois, volte para a tela pedida.
- Ao entrar e ao sair, **limpe os dados em cache**, para uma conta não ver os da outra.
- Campo de telefone com `type="tel"` e `autocomplete="tel"`; senhas com
  `autocomplete` `current-password` ou `new-password`, aceitando colar.
- O código de recuperação aparece uma vez, com opção de copiar ou selecionar, e a tela só
  segue depois de a pessoa marcar que guardou.
- A tela de entrar oferece "Esqueci a senha" e "Eu tinha conta com e-mail".

## Participantes e convites

Participante e membro são a **mesma pessoa**
([ADR 0013](adr/0013-participante-e-membro-por-convite.md)). Quem cria o grupo é o
**líder** (`owner` na API) e já é participante. Os demais só entram aceitando um convite
dele, e **só então aparecem no grupo e podem entrar em despesas**.

### Situação do participante

| `has_account` | `active` | Quem é | Pode |
| --- | --- | --- | --- |
| `true` | `true` | está no grupo | tudo que o papel permite |
| `true` | `false` | saiu ou foi removido, mas tem histórico | nada: sem acesso |
| `false` | `false` | cadastrado antes desta mudança, sem conta | ser convidado |

Participante inativo continua nas despesas, pagamentos, saldos e transferências em que já
está, e **pode quitar dívida por pagamento**. Não entra em despesa nova.

### Convite

- O líder informa o nome e o telefone. A API devolve um `token` **uma única vez**; no banco
  fica só o SHA-256.
- Vale **7 dias**, serve **uma vez** e só para a conta **com aquele telefone**.
- Um convite novo para o mesmo grupo e telefone revoga o anterior. O líder pode revogar.
  Excluir o grupo invalida os convites.
- Com `participant_id`, o convite é para um participante sem conta: ao aceitar, a conta
  assume aquele participante, **com todo o histórico**.
- Quem já esteve no grupo e aceita um novo convite volta a ser o **mesmo participante**,
  mesmo que o convite cite outro `participant_id`.
- Inválido, vencido, usado ou revogado respondem igual: `404` (`invite_not_found`).

### Enviar o convite

A API não envia nada. A tela monta o link `<endereço da tela>/convite#<token>`, mostra a
mensagem pronta e oferece:

- **Copiar mensagem**, em um toque. Onde `navigator.clipboard` não existe (HTTP fora de
  `localhost`), copie pela seleção do texto (`document.execCommand('copy')`); se ainda
  assim falhar, deixe a mensagem selecionada e avise.
- **Abrir no WhatsApp:** `https://wa.me/<telefone sem +>`, **sem `text` nem outro
  parâmetro**. Abre a conversa, e o líder cola a mensagem. É de graça e quem envia é o
  líder, pelo próprio aplicativo.

A mensagem é: "Oi, {nome}! Estou dividindo contas no Rachaí. Entra no grupo {grupo} por
este link: {link}".

**O token nunca entra em um endereço enviado a um servidor**, nem do Rachaí nem do
WhatsApp. Ele chega à outra pessoa apenas dentro da mensagem colada.

O token vai depois do `#`, que o navegador não envia ao servidor. A tela o guarda só na
memória ou no próprio endereço enquanto a pessoa entra ou se cadastra, e o manda no corpo.

**O link só abre para quem alcança o computador que roda o Rachaí.** Aberta em `localhost`,
a tela deve avisar que o link não vai funcionar em outro aparelho. Veja o
[plano de HTTPS](plano-https-e-copias.md).

### Remover ou sair

O líder remove qualquer participante, menos a si mesmo. Cada pessoa pode sair. O líder não
sai (`409`, `owner_cannot_leave`).

| Situação do participante | O que acontece |
| --- | --- |
| nunca usado em despesa ou pagamento | é apagado |
| pagou, está em uma divisão (mesmo com parte `0`) ou em um pagamento (mesmo desfeito) | fica inativo: perde o acesso; histórico e saldo continuam |

A API responde `204` quando apaga e `200`, com o [participante](#participant) já inativo,
quando o histórico o mantém. Pode ser removido com saldo diferente de zero: a tela mostra o
saldo e pede confirmação. Se há despesa ou pagamento, avisa: "Este participante tem
despesas ou pagamentos. Ele sai do grupo, mas o histórico fica."
Convites pendentes ligados a ele são revogados.

## Acesso aos grupos

O acesso é do **participante ativo** ligado à conta.

| Ação no grupo | Participante | Líder |
| --- | --- | --- |
| ver grupo, participantes, despesas, saldos e pagamentos | sim | sim |
| lançar, editar e excluir despesa | sim | sim |
| registrar e desfazer pagamento | sim | sim |
| sair do grupo | sim | não |
| convidar, ver e revogar convites | não | sim |
| renomear e remover outros participantes | não | sim |
| renomear e excluir o grupo | não | sim |

- `GET /groups` traz só os grupos em que a conta é participante ativo.
- Grupo que não existe e grupo sem acesso respondem igual: `404` (`group_not_found`). Isso
  vale para todas as rotas abaixo de `/groups/{group_id}`.
- Ação só do líder pedida por outra pessoa: `403` (`owner_required`).
- Remover alguém tira o acesso na requisição seguinte. Há no máximo um líder por grupo e não
  há transferência.

## Contas e grupos anteriores

A migração não apaga nenhum dado existente
([ADR 0016](adr/0016-migracao-sem-apagar-dados.md)). Isso é sobre a mudança: excluir um
participante **nunca usado** já é possível desde a Sprint 4 e continua, por ação do líder
ou da própria pessoa ao [sair](#remover-ou-sair).

- **Conta criada com e-mail:** precisa ser atualizada uma vez, em
  [`POST /auth/migrate`](#post-authmigrate), informando nome, telefone e uma senha nova. Até
  lá não há sessão. Depois, entra só por telefone.
- **Líder antigo:** vê os grupos pendentes em [`GET /claims`](#get-claims) e escolhe quem é
  na lista de participantes, ou entra como participante novo. Só então o grupo volta a
  aparecer.
- **Membros antigos:** são convidados de novo pelo líder, de preferência com o
  `participant_id` que corresponde a cada um.
- **Participantes sem conta:** continuam com o histórico, inativos, até aceitarem um
  convite.

### Conta antiga com a senha esquecida

Sem a senha antiga não há como atualizar a conta pela aplicação. Quem administra o
computador pode criar uma senha temporária:

```bash
docker compose exec api python -m app.reset_legacy_password --email conta@exemplo.com
```

- Vale **somente para conta ainda sem telefone**. Conta já atualizada, ou e-mail sem
  conta, termina com erro, sem alterar.
- Pede para digitar o e-mail de novo, como confirmação. Sem a confirmação igual, ou sem
  terminal interativo, nada muda.
- Gera 20 caracteres aleatórios, mostra uma única vez e guarda só o hash Argon2id. A
  senha anterior deixa de valer; repetir gera outra e invalida a temporária anterior.
- A pessoa usa a temporária em [`POST /auth/migrate`](#post-authmigrate) e escolhe uma
  senha diferente. A temporária não vence sozinha: entregue-a em mãos e não guarde a
  saída do terminal.
- Não apaga nada, não mexe em grupos e não registra a senha em log.
- **Executado somente à mão.** Nenhuma automação o chama, e ninguém o executa sobre os
  dados do dono do projeto sem a aprovação dele. Testes usam dados fictícios. Quem roda
  o comando consegue assumir a conta: confirme pessoalmente quem pediu.

### Grupos sem dono

Grupos criados antes do login continuam invisíveis até alguém os atribuir:

```bash
docker compose exec api python -m app.assign_groups --phone +5500900000001
```

O comando registra a conta como líder pendente de **todos** os grupos sem líder (ou de um
só, com `--group-id`); a pessoa conclui em `GET /claims`. Não altera grupo que já tem
líder, não apaga nada e, repetido, não muda nada. Telefone sem conta termina com erro. Duas
execuções ao mesmo tempo: uma conclui e a outra termina com uma mensagem clara, sem
alterar.

Ele é **executado somente à mão**: migração, subida do Compose, script ou CI nunca o
chamam. Ninguém o executa sobre os dados do dono do projeto sem a aprovação dele. Testes
usam um projeto próprio, com dados fictícios.

## Formato de erros

Todo erro tratado pela API tem este corpo:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Dados inválidos.",
    "fields": [
      {
        "field": "name",
        "code": "too_long",
        "message": "O nome pode ter no máximo 80 caracteres."
      }
    ]
  }
}
```

- `code` é estável: a tela decide o que fazer por ele.
- `message` é um texto em português que pode ser mostrado. Pode mudar sem aviso.
- A tela pode ter textos próprios, escolhidos pelo `code` e, nos erros de campo, pelo
  campo e pelo `fields[].code`; mostra o `message` quando não tem texto para aquele
  código.
- `fields` está sempre presente; é uma lista vazia quando o erro não é de um campo.

| Status | `error.code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | requisição inválida |
| `401` | `not_authenticated` | falta uma [sessão](#sessão) válida |
| `401` | `invalid_credentials` | telefone, e-mail, senha ou código de recuperação errados |
| `403` | `origin_not_allowed` | [origem](#origem-das-requisições) não aceita |
| `403` | `owner_required` | só o líder do grupo pode fazer |
| `403` | `invite_phone_mismatch` | o convite é para outro telefone |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `invite_not_found` | convite inválido, vencido, usado ou revogado |
| `404` | `claim_not_found` | a conta não tem esse grupo pendente |
| `404` | `expense_not_found` | a despesa não existe no grupo |
| `404` | `participant_not_found` | o participante não existe no grupo |
| `404` | `payment_not_found` | o pagamento não existe no grupo |
| `404` | `not_found` | a rota não existe |
| `405` | `method_not_allowed` | método não aceito na rota |
| `409` | `participant_name_taken` | já há participante com esse nome no grupo |
| `409` | `phone_taken` | já há conta com o telefone |
| `409` | `already_participant` | a conta já participa do grupo |
| `409` | `participant_has_account` | o participante já está ligado a uma conta |
| `409` | `owner_cannot_leave` | o líder não pode sair nem ser removido |
| `409` | `expense_changed` | a despesa mudou depois da `version` enviada |
| `409` | `payment_exceeds_balance` | o pagamento passa do que está em aberto |
| `413` | `payload_too_large` | [corpo grande demais](#limites-de-tamanho) |
| `429` | `too_many_attempts` | [limite de tentativas](#limite-de-tentativas) |
| `500` | `internal_error` | falha inesperada; sem detalhes internos |

O formato vale também para os erros que o FastAPI gera sozinho. Erro de validação, que no
FastAPI seria `422`, responde `400` nesta API (inclusive na documentação em `/docs`).
Falha de rede ou resposta fora deste formato (pode ocorrer em um `500`): a tela mostra uma
mensagem genérica e permite tentar de novo.

### Erros de campo (`400`)

`field` é o nome do campo do corpo ou do parâmetro (`group_id`, `expense_id`, `invite_id`,
`participant_id`, `payment_id`, `version`), ou `body` quando o problema é o corpo inteiro. Vem no máximo um erro por
campo; em uma lista, o `field` é o nome da lista, sem posição.

| `fields[].code` | Quando |
| --- | --- |
| `required` | campo obrigatório ou corpo ausente; `null`; texto vazio ou só com espaços; lista vazia |
| `invalid_type` | tipo errado, como número em `name`, lista no lugar do objeto ou `version` que não é inteiro |
| `invalid_characters` | caractere de controle, invisível ou não permitido, ou nome sem letra, número, pontuação ou símbolo |
| `too_long` | acima do limite de caracteres, ou de itens em uma lista |
| `too_short` | abaixo do mínimo de caracteres |
| `unknown_field` | campo que a rota não aceita |
| `invalid_json` | corpo que não é JSON válido |
| `invalid_format` | identificador que não é um UUID, ou telefone ou e-mail fora do formato |
| `out_of_range` | número fora dos limites |
| `duplicate` | item repetido em uma lista |
| `not_in_group` | participante que não existe no grupo |
| `same_participant` | quem paga e quem recebe são a mesma pessoa |
| `inactive_participant` | participante inativo em despesa |
| `common_password` | senha comum ou igual ao telefone |
| `same_password` | a senha nova é igual à atual |

Ordem de verificação da requisição:

1. tamanho do corpo (`413`);
2. origem, nas requisições que mudam dados (`403`);
3. sessão, nas rotas que a exigem (`401`);
4. formato dos campos e parâmetros, inclusive as regras de senha (`400`);
5. limite de tentativas, nas rotas de conta e de ver ou aceitar convite (`429`);
6. o grupo existe e a conta tem acesso (`404`);
7. papel da conta no grupo (`403`);
8. limite de tentativas, ao criar convite (`429`);
9. o item citado existe: despesa, participante, pagamento, convite ou grupo pendente
   (`404`);
10. participantes citados no corpo pertencem ao grupo (`400`, `not_in_group`) e, em
    despesa, podem ser usados (`400`, `inactive_participant`);
11. conflito (`409`).

Um corpo que não é JSON pode responder `400` antes da conferência de sessão.

## Limites de tamanho

### Corpo da requisição

O corpo pode ter até **65.536 bytes** (64 KiB), em qualquer rota. Acima disso a resposta é
`413`, antes de qualquer outra verificação ([ADR 0007](adr/0007-limite-de-tamanho.md)):

- com `Content-Length` acima do limite, a API responde sem ler o corpo;
- sem esse cabeçalho (envio em partes), a API conta os bytes e para de ler ao passar do
  limite.

Um corpo de 65.536 bytes passa por esta conferência; um de 65.537, não. A maior
requisição normal, com 500 participantes na divisão, fica perto de 20 mil bytes. A API
pode encerrar a conexão sem receber o restante: o cliente pode ver uma falha de rede no
lugar do `413`.

```json
{
  "error": {
    "code": "payload_too_large",
    "message": "A requisição é grande demais.",
    "fields": []
  }
}
```

### Texto bruto

`name` e `description` podem ter até **1.000** caracteres (code points) do jeito que
chegam, contando espaços. Acima disso o erro é `too_long`, sem normalizar o texto, com a
mesma mensagem do limite do campo. É o passo 2 das
[regras para nomes](#regras-para-nomes).

| Enviado em `name` ou `description` | Resultado |
| --- | --- |
| `Ana` e espaços, 1.000 caracteres ao todo | aceito como `Ana` |
| `Ana` e espaços, 1.001 caracteres ao todo | `400`, `too_long` |
| 1.001 espaços | `400`, `too_long` |
| texto de 5 MB | `413`, `payload_too_large` |

## Regras para nomes

Valem para o `name` de grupo, participante, conta e convite. A API aplica nesta ordem:

1. O valor precisa ser texto (`invalid_type`).
2. Confere o limite do [texto bruto](#texto-bruto) (`too_long`).
3. Normaliza em Unicode NFC.
4. Remove espaços das pontas e troca cada sequência de espaços em branco (inclusive
   tabulação e quebra de linha) por um espaço.
5. Rejeita [caracteres não permitidos](#caracteres-não-permitidos), como os de controle
   que restarem e os invisíveis (`invalid_characters`).
6. Rejeita o resultado vazio (`required`).
7. Exige ao menos uma letra, número, pontuação ou símbolo, categorias `L`, `N`, `P` ou
   `S` (`invalid_characters`).
8. Confere o limite, contado em caracteres Unicode (code points): **80** para grupo e
   **50** para participante, conta e convite (`too_long`).

O nome é salvo e devolvido já normalizado. Na tela, conte com `[...name].length`, porque
`name.length` e `maxLength` contam um emoji como 2 ou mais.

### Caracteres não permitidos

Sem esta regra, `Ana` e `Ana` seguido de um caractere invisível seriam dois participantes
com o mesmo nome na tela. A API não remove esses caracteres em silêncio: recusa o nome.

| Rejeitado | Exceção |
| --- | --- |
| Todas as categorias Unicode `C`: `Cc` (controle), `Cf` (formato, como U+200B, U+00AD e U+FEFF), `Cs` (surrogate), `Co` (uso privado) e `Cn` (não atribuído) | U+200D dentro de um emoji composto |
| U+FE00 a U+FE0F (seletores de variação) | U+FE0F depois de um símbolo ou em tecla numérica |
| Invisíveis de outras categorias: U+034F, U+115F, U+1160, U+17B4, U+17B5, U+180B a U+180D, U+180F, U+2800, U+3164, U+FFA0 e U+E0100 a U+E01EF | nenhuma |

As exceções valem somente nestas posições:

- **U+200D:** o caractere anterior é das categorias `So` ou `Sk`, ou é U+FE0F; o seguinte é
  `So` ou `Sm`. No começo ou no fim do nome, ou entre letras, é rejeitado.
- **U+FE0F:** o caractere anterior é das categorias `S` ou `P` e vale U+00A9 ou mais; ou é
  `#`, `*` ou um dígito de `0` a `9`, e o seguinte é U+20E3.

Exemplos, com o nome escrito como em JSON:

| `name` enviado | Resultado |
| --- | --- |
| `"Ana\u200B"` | `400`, `invalid_characters` |
| `"Ana\u200D"` | `400`, `invalid_characters` |
| `"An\u00ADa"` | `400`, `invalid_characters` |
| `"Ana\uFE0F"` | `400`, `invalid_characters` |
| `"Ana 👩\u200D💻"` | aceito |
| `"Ana ❤\uFE0F"` | aceito |

Corpo do erro:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Dados inválidos.",
    "fields": [
      {
        "field": "name",
        "code": "invalid_characters",
        "message": "O nome tem caracteres não permitidos."
      }
    ]
  }
}
```

Limites conhecidos:

- Bandeiras de regiões, como a da Escócia, usam caracteres `Cf` e são rejeitadas.
- Emojis mais novos que a versão do Unicode usada pelo Python da API contam como não
  atribuídos e são rejeitados.
- Nomes apenas parecidos continuam diferentes, como os escritos com letras iguais de
  alfabetos distintos, ou um símbolo com e sem U+FE0F.

A implementação deve ter um teste para cada exemplo acima.

## Regras para despesas

A data da despesa é a da criação; não há campo para informá-la, e editar não a muda.
Para o grupo e os participantes, veja
[editar e excluir](#editar-e-excluir-grupos-e-participantes).

### Descrição

`description` segue as [regras para nomes](#regras-para-nomes), inclusive os
[caracteres não permitidos](#caracteres-não-permitidos), com limite de **100** caracteres.
Descrições podem se repetir.

### Valor

`amount_cents` é um número inteiro em JSON, de **1** a **100000000** (R$ 0,01 a
R$ 1.000.000,00).

| `amount_cents` enviado | Resultado |
| --- | --- |
| `1250` | aceito (R$ 12,50) |
| `1` | aceito |
| `100000000` | aceito |
| `0` | `400`, `out_of_range` |
| `-100` | `400`, `out_of_range` |
| `100000001` | `400`, `out_of_range` |
| `12.5` | `400`, `invalid_type` |
| `1250.0` | `400`, `invalid_type` |
| `"1250"` | `400`, `invalid_type` |
| `true` | `400`, `invalid_type` |
| `null` | `400`, `required` |

### Quem pagou

`paid_by_id` é o `id` de um participante **ativo** do grupo. Quem pagou não precisa estar
na divisão.

### Entre quem dividir

`split_between_ids` é opcional:

- **ausente:** todos os participantes **ativos** que o grupo tem no momento;
- **presente:** de 1 a 500 `id`s de participantes ativos do grupo, sem repetição.

Participante inativo em `paid_by_id` ou na lista: `400`, `inactive_participant`, depois de
`not_in_group`. A [edição](#edição) mantém quem já estava na despesa.

`null` e `[]` são erro (`required`), para ninguém dividir com todos por engano. O limite de
500 vale para a lista enviada, não para o tamanho do grupo. A API confere nesta ordem e
devolve só o primeiro erro do campo:

1. é uma lista (`invalid_type`; `null` é `required`);
2. não está vazia (`required`);
3. tem no máximo 500 itens (`too_long`);
4. item a item, na ordem enviada: é um texto (`invalid_type`) com um UUID
   (`invalid_format`);
5. não há repetidos, comparando os UUIDs sem diferenciar maiúsculas (`duplicate`);
6. depois de confirmado o grupo, todos pertencem a ele (`not_in_group`);
7. todos podem ser usados (`inactive_participant`).

### Divisão

A divisão é em partes iguais. Com `total = amount_cents` e `n` pessoas:

1. cada pessoa recebe `total // n` (divisão inteira);
2. sobram `total % n` centavos, entregues um a um às primeiras pessoas da divisão na
   ordem de inclusão no grupo, a mesma de
   [`GET /groups/{group_id}/participants`](#get-groupsgroup_idparticipants).

A ordem de `split_between_ids` não muda o resultado. A soma das partes é sempre igual ao
total. Nos exemplos, A, B, C… foram adicionados ao grupo nessa ordem:

| Total | Divisão enviada | Partes |
| --- | --- | --- |
| `1000` | A, B, C | A `334`, B `333`, C `333` |
| `1000` | C, B, A | A `334`, B `333`, C `333` |
| `1001` | A, B, C | A `334`, B `334`, C `333` |
| `999` | A, B, C | A `333`, B `333`, C `333` |
| `100` | A, B, C, D, E, F, G | A `15`, B `15`, C a G `14` cada |
| `1000` | C, B | B `500`, C `500` |
| `1` | A, B, C | A `1`, B `0`, C `0` |
| `5000` | A | A `5000` |

As partes são gravadas na criação ([ADR 0004](adr/0004-despesas-e-divisao.md)) e
recalculadas a cada [edição](#editar-e-excluir-despesas): participante adicionado depois
não entra sozinho em despesa antiga.

## Editar e excluir despesas

Decisões no [ADR 0006](adr/0006-editar-e-excluir-despesas.md).

### Versão

Toda despesa tem `version`: começa em `1` e sobe 1 a cada edição aceita, mesmo que nada
mude. Para editar ou excluir, envie a `version` que a tela mostrou, um inteiro de **1** a
**2147483647**. Se a despesa mudou depois disso, a resposta é `409` (`expense_changed`) e
nada é alterado. Assim, de duas mudanças feitas sobre a mesma versão, só a primeira vale:

| Primeira mudança aceita | Segunda, com a versão antiga | Resposta da segunda |
| --- | --- | --- |
| edição | edição ou exclusão | `409`, `expense_changed` |
| exclusão | edição ou exclusão | `404`, `expense_not_found` |

### Edição

A edição envia `description`, `amount_cents`, `paid_by_id` e `version`, com as mesmas
regras da criação. `split_between_ids` é opcional e, **diferente da criação**:

- **ausente:** mantém as pessoas que já estão na divisão, quantas forem;
- **presente:** substitui a divisão, com as regras de
  [entre quem dividir](#entre-quem-dividir); `null` e `[]` são erro (`required`).

Quem já era pagador ou estava na divisão pode continuar, mesmo inativo. Colocar um inativo
que não estava naquele lugar é `400` (`inactive_participant`): o pagador só pode continuar
o mesmo, e a divisão só aceita inativos que já estavam nela.

As partes são sempre recalculadas pela regra de [divisão](#divisão), com o novo total.
Quem entrou no grupo depois da despesa pode passar a pagar ou a dividir, mas só se a
requisição citar essa pessoa. `id`, `group_id` e `created_at` não mudam, e a despesa fica
no mesmo lugar da lista.

Exemplos: despesa de `1000` dividida por A, B e C; depois D entra no grupo.

| `amount_cents` | `split_between_ids` | Partes depois da edição |
| --- | --- | --- |
| `1000` | ausente | A `334`, B `333`, C `333` |
| `900` | ausente | A `300`, B `300`, C `300` |
| `1000` | A, B, C, D | A, B, C e D `250` cada |
| `1000` | D | D `1000` |

### Exclusão

Apaga a despesa e as partes, de forma definitiva: não há como desfazer. A tela pede
confirmação antes.

### Na tela

- A edição começa com os valores atuais; o valor pode ser preenchido como o `Intl` o
  exibe, que a [leitura](#valores-em-reais-na-tela) aceita.
- Se as pessoas marcadas não mudaram, não envie `split_between_ids`.
- No `409`, recarregue despesas e saldos, mostre a despesa atual e peça para refazer a
  edição ou confirmar de novo a exclusão. Nunca reenvie sozinho com a versão nova.
- No `404` `expense_not_found`, recarregue a lista; em uma exclusão, o resultado desejado
  já aconteceu.
- Sem resposta, recarregue a lista antes de permitir reenviar.
- Depois de criar, editar ou excluir, recarregue os saldos.
- Em grupo com algum [pagamento](#pagamentos) não desfeito, antes de salvar uma edição ou
  confirmar uma exclusão, avise: "Há pagamentos registrados neste grupo. Mudar despesas
  muda os saldos, e quem já pagou pode passar a ter a receber. Os pagamentos não mudam."
  A tela não calcula o resultado antes. Se a lista de pagamentos não carregar, mostre o
  aviso mesmo assim.

## Editar e excluir grupos e participantes

O grupo é editado e excluído somente pelo [líder](#acesso-aos-grupos). Decisões no
[ADR 0011](adr/0011-editar-e-excluir-grupos-e-participantes.md) e, para os participantes,
no [ADR 0013](adr/0013-participante-e-membro-por-convite.md).

### Grupo

- Editar muda o nome, com as [regras para nomes](#regras-para-nomes). Não há versão: vale a
  última mudança.
- Excluir é uma **exclusão lógica**: o grupo some de `GET /groups` e todas as rotas dele
  respondem `404` `group_not_found`, para todos, inclusive o líder. Participantes,
  despesas, pagamentos e convites **ficam guardados no banco**.
- Pode ser excluído mesmo com dívidas em aberto. Não há rota para desfazer: recuperar
  exige alterar o banco, com a aprovação do dono do projeto.
- A tela pede confirmação, mostra o nome do grupo e avisa que ele some para todos.

### Participante

- O líder muda o nome, com as [regras para nomes](#regras-para-nomes). `id` e `created_at`
  não mudam, então a ordem e as partes das despesas ficam iguais.
- O nome é único no grupo, contando os inativos. A comparação ignora maiúsculas e
  minúsculas, mas diferencia acentos: com `João` no grupo, `joão` é recusado e `Joao` é
  aceito. É a do `lower()` do PostgreSQL, aplicada ao nome já normalizado e garantida pelo
  [índice único](ARCHITECTURE.md#modelo-de-dados). Trocar só maiúsculas do próprio nome é
  aceito.
- Excluir segue as regras de [remover ou sair](#remover-ou-sair).

## Pagamentos

Registram que um participante pagou outro, por fora do Rachaí: nenhum dinheiro é movido
([ADR 0010](adr/0010-pagamentos.md)). Marcar uma dívida como paga é registrar o pagamento
de uma [transferência sugerida](#transferências-sugeridas).

- `from_participant_id` pagou `amount_cents` a `to_participant_id`. Os dois são
  participantes diferentes do grupo, ativos ou não. O valor segue as [regras do valor](#valor), de 1 a
  100000000; dívida maior é registrada em partes.
- O valor não pode passar do que quem paga **deve** nem do que quem recebe **tem a
  receber** naquele momento. Passando, `409` (`payment_exceeds_balance`). Pagar parte é
  aceito, e quem paga não precisa seguir a transferência sugerida.
- Dois registros ao mesmo tempo são conferidos um depois do outro: o segundo já enxerga o
  primeiro.
- **Desfazer** preenche `canceled_at`. O registro continua na lista e deixa de contar nos
  saldos. Desfazer de novo responde `200` sem mudar nada. Não há como editar um pagamento
  nem reativar um desfeito: registre outro.
- Editar ou excluir despesas não altera pagamentos. Os saldos são recalculados, e quem já
  pagou pode passar a ter a receber.

Exemplos, com saldos A `-584`, B `917` e C `-333`:

| Pagamento | Resultado |
| --- | --- |
| A→B `584` | `201`; A fica quite |
| A→B `300` | `201`; A `-284`, B `617` |
| A→B `585` | `409`: A deve só `584` |
| C→B `334` | `409`: C deve só `333` |
| B→A `1` | `409`: B não deve nada |
| A→C `100` | `409`: C não tem a receber |
| A→A `100` | `400`, `same_participant` |
| A→B `0` | `400`, `out_of_range` |

### Na tela

- Em cada transferência sugerida, "Registrar pagamento" abre uma confirmação com o valor,
  que pode ser reduzido.
- A lista de pagamentos marca como "cancelado" os que foram desfeitos e oferece
  "Cancelar pagamento", com confirmação, nos demais.
- Depois de registrar ou cancelar, recarregue pagamentos e saldos. No `409`, recarregue os
  saldos antes de tentar de novo.
- Sem resposta, recarregue a lista antes de permitir reenviar.
- Logo antes de enviar, busque os pagamentos de novo; se a busca falhar, não envie.
- Se já há um pagamento não desfeito com o mesmo pagador, recebedor e valor, avise e peça
  confirmação antes de enviar: a API aceita dois pagamentos parciais iguais que caibam na
  dívida. Não há chave de idempotência.
- Texto do `payment_exceeds_balance`: "Este valor passa do que está em aberto".

## Saldos

Calculados na leitura, a partir das despesas e dos [pagamentos](#pagamentos) não desfeitos
do grupo; nenhum saldo é gravado ([ADR 0005](adr/0005-saldos-e-transferencias.md)). Para
cada participante:

- `paid_cents`: soma dos `amount_cents` das despesas que ele pagou;
- `share_cents`: soma das partes dele;
- `sent_cents`: soma dos pagamentos que ele fez;
- `received_cents`: soma dos pagamentos que ele recebeu;
- `balance_cents = paid_cents - share_cents + sent_cents - received_cents`: positivo, tem
  a receber; negativo, deve; `0`, está quite.

A soma dos `balance_cents` de um grupo é sempre `0`. Os campos são inteiros e podem
passar do limite de uma despesa.

Exemplo: A paga `3000`, divididos por A, B e C. A tem `paid_cents` `3000`, `share_cents`
`1000` e `balance_cents` `2000`; B e C ficam com `-1000` cada. As transferências são
B→A `1000` e C→A `1000`. Se B registra o pagamento de `1000` a A, ficam A `1000`, B `0` e
C `-1000`, e a única transferência é C→A `1000`. Desfeito o pagamento, voltam os saldos
anteriores.

### Consultas ao banco

Além da conferência da sessão (uma consulta, encerrada antes), a resposta `200` usa sempre
**6 consultas** (`SELECT`), com qualquer número de despesas, pagamentos e participantes,
inclusive nenhum:

1. o grupo, já conferindo o acesso da conta;
2. os participantes, na ordem de inclusão;
3. a soma de `amount_cents` das despesas por pagador;
4. a soma de `share_cents` por participante, nas despesas do grupo;
5. a soma dos pagamentos não desfeitos por quem pagou;
6. a soma dos pagamentos não desfeitos por quem recebeu.

As somas são feitas no PostgreSQL (`sum` com `GROUP BY`): a API não carrega as despesas,
as partes nem os pagamentos. As consultas leem um único retrato do banco.

### Transferências sugeridas

Dizem quem paga quanto a quem para zerar os saldos:

1. Quem tem o maior valor a pagar transfere para quem tem o maior valor a receber. O
   `amount_cents` é o menor dos dois valores.
2. Em empate, de cada lado, vem primeiro quem entrou antes no grupo.
3. Desconte o valor dos dois e repita até ninguém dever.

A lista sai na ordem em que as transferências são geradas. Os mesmos dados dão sempre a
mesma lista. Cada transferência tem ao menos 1 centavo, ninguém paga e recebe ao mesmo
tempo e, com `k` pessoas de saldo diferente de zero, há no máximo `k - 1` transferências.
O resultado não garante o menor número possível: na última linha da tabela, seriam
possíveis 3.

Nos exemplos, A, B, C… foram adicionados ao grupo nessa ordem:

| Saldos | Transferências, em ordem |
| --- | --- |
| A `0`, B `0` | nenhuma |
| A `666`, B `-333`, C `-333` | B→A `333`, C→A `333` |
| A `1000`, B `-400`, C `-600` | C→A `600`, B→A `400` |
| A `500`, B `500`, C `-500`, D `-500` | C→A `500`, D→B `500` |
| A `700`, B `300`, C `-500`, D `-500` | C→A `500`, D→B `300`, D→A `200` |
| A `600`, B `400`, C `-400`, D `-300`, E `-300` | C→A `400`, D→B `300`, E→A `200`, E→B `100` |

As sugestões mudam quando as despesas mudam e quando um [pagamento](#pagamentos) é
registrado ou desfeito.

## Valores em reais na tela

A API só trabalha com centavos. A tela converte o texto digitado sem passar por número
decimal:

1. Remove espaços das pontas e um `R$` no começo, com os espaços que o seguem. Espaço é
   tudo o que `trim()` e `\s` do JavaScript tratam como espaço, inclusive o não separável
   (U+00A0), que o `Intl` escreve entre `R$` e o número.
2. Aceita somente `^([1-9][0-9]{0,2}(\.[0-9]{3})+|0|[1-9][0-9]*)(,[0-9]{1,2})?$`: ponto
   só como separador de milhar, vírgula como decimal e nenhum zero à esquerda (`0,50` é
   aceito; `00,50` não).
3. Calcula `reais * 100 + centavos`, com números inteiros: os `reais` sem os pontos, e os
   `centavos` completados à direita até dois dígitos (`5` vira `50`; sem vírgula, `0`).
4. Confere os [limites do valor](#valor).

| Digitado | `amount_cents` |
| --- | --- |
| `12` | `1200` |
| `12,5` | `1250` |
| `12,50` | `1250` |
| `12,05` | `1205` |
| `0,01` | `1` |
| `1234,56` | `123456` |
| `1.234,56` | `123456` |
| `1.234` | `123400` |
| `R$ 1.000.000,00` | `100000000` |
| `"R$\u00A012,50"` (texto em JavaScript, como o `Intl` escreve) | `1250` |
| `12.34` | recusado |
| `0.500` | recusado |
| `0,005` | recusado |
| `12,` | recusado |
| `012,50` | recusado |
| `0012` | recusado |
| `01.234,56` | recusado |
| `-1` | recusado |
| `0` | recusado (abaixo do mínimo) |
| `1.000.000,01` | recusado (acima do máximo) |

Para exibir, use `Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })`
sobre `centavos / 100`. Essa divisão serve só para mostrar o valor.

## Objetos

### Group

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `name` | texto | 1 a 80 caracteres |
| `created_at` | data e hora | gerada pela API |
| `role` | texto | papel da conta que pediu: `owner` ou `member` |

### User

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `name` | texto | 1 a 50 caracteres |
| `phone` | texto | E.164, único |
| `created_at` | data e hora | gerada pela API |

### Participant

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `group_id` | UUID | grupo a que pertence |
| `name` | texto | 1 a 50 caracteres, único no grupo |
| `role` | texto | `owner` (líder) ou `member` |
| `active` | booleano | tem acesso e pode entrar em despesa nova |
| `has_account` | booleano | está ligado a uma conta |
| `created_at` | data e hora | gerada pela API |

### Invite

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `name` | texto | nome com que a pessoa vai aparecer |
| `phone` | texto | telefone convidado, E.164 |
| `participant_id` | UUID ou `null` | participante sem conta que será assumido |
| `created_at` | data e hora | gerada pela API |
| `expires_at` | data e hora | 7 dias depois |

### Expense

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `group_id` | UUID | grupo a que pertence |
| `description` | texto | 1 a 100 caracteres |
| `amount_cents` | inteiro | total em centavos |
| `paid_by_id` | UUID | participante que pagou |
| `shares` | lista de Share | uma por pessoa da divisão, na ordem de inclusão no grupo |
| `created_at` | data e hora | gerada pela API |
| `version` | inteiro | começa em 1 e sobe a cada [edição](#versão) |

### Share

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `participant_id` | UUID | pessoa que divide |
| `share_cents` | inteiro | parte dela, em centavos; pode ser `0` |

### Balance

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `participant_id` | UUID | participante |
| `paid_cents` | inteiro | quanto pagou, em centavos |
| `share_cents` | inteiro | soma das partes dele, em centavos |
| `sent_cents` | inteiro | soma dos pagamentos feitos, em centavos |
| `received_cents` | inteiro | soma dos pagamentos recebidos, em centavos |
| `balance_cents` | inteiro | `paid_cents - share_cents + sent_cents - received_cents`; negativo quando deve |

### Transfer

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `from_participant_id` | UUID | quem paga |
| `to_participant_id` | UUID | quem recebe |
| `amount_cents` | inteiro | valor da transferência, em centavos; ao menos `1` |

### Payment

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `group_id` | UUID | grupo a que pertence |
| `from_participant_id` | UUID | quem pagou |
| `to_participant_id` | UUID | quem recebeu |
| `amount_cents` | inteiro | valor, em centavos |
| `created_at` | data e hora | gerada pela API |
| `canceled_at` | data e hora ou `null` | quando foi desfeito; `null` se vale |

## Rotas

As rotas com sessão também respondem os erros gerais de [formato](#formato-de-erros): `401`
sem sessão, `403` de origem nas que mudam dados e, abaixo de um grupo, `404`
`group_not_found` para quem não tem acesso. As tabelas de cada rota não repetem o `401` e
o `403` de origem.

### POST /auth/register

Cria uma conta e já entra nela.

- Autenticação: não

Requisição

```json
{ "name": "Ana", "phone": "+5500900000001", "password": "frase ficticia para exemplo" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `name` | texto | sim | [regras para nomes](#regras-para-nomes), até 50 |
| `phone` | texto | sim | [telefone](#telefone) |
| `password` | texto | sim | [regras de senha](#senha) |

Resposta de sucesso: `201`, com o [cookie da sessão](#sessão) e o
[código de recuperação](#código-de-recuperação)

```json
{
  "user": {
    "id": "d2b6f0a4-8c15-4e7b-9a3d-6f1c2b8e5a90",
    "name": "Ana",
    "phone": "+5500900000001",
    "created_at": "2026-12-01T14:00:00Z"
  },
  "recovery_code": "7K3QF-9XH2M-4TBDA-0WNPR"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | corpo, nome, telefone ou senha inválidos |
| `409` | `phone_taken` | já há conta com o telefone |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

```json
{
  "error": {
    "code": "phone_taken",
    "message": "Já existe uma conta com esse telefone.",
    "fields": []
  }
}
```

### POST /auth/login

Entra em uma conta.

- Autenticação: não

Requisição

```json
{ "phone": "+5500900000001", "password": "frase ficticia para exemplo" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `phone` | texto | sim | até 40 caracteres |
| `password` | texto | sim | até 128, normalizada em NFC |

O login não aplica as regras do cadastro: telefone fora do formato ou senha curta respondem
`401`, como qualquer credencial errada.

Resposta de sucesso: `200`, com o [cookie da sessão](#sessão) e o [User](#user)

```json
{
  "id": "d2b6f0a4-8c15-4e7b-9a3d-6f1c2b8e5a90",
  "name": "Ana",
  "phone": "+5500900000001",
  "created_at": "2026-12-01T14:00:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | corpo inválido; campo ausente, de outro tipo ou longo demais |
| `401` | `invalid_credentials` | telefone ou senha errados |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

```json
{
  "error": {
    "code": "invalid_credentials",
    "message": "Telefone ou senha incorretos.",
    "fields": []
  }
}
```

### POST /auth/logout

Encerra a sessão atual.

- Autenticação: não é exigida

Requisição sem corpo.

Resposta de sucesso: `204`, que encerra a sessão no servidor e manda o navegador apagar o
cookie (`Max-Age=0`). Sem sessão, ou com sessão vencida, a resposta é a mesma.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `403` | `origin_not_allowed` | [origem](#origem-das-requisições) não aceita |

### GET /auth/me

Mostra a conta da sessão.

- Autenticação: [sessão](#sessão)

Requisição sem corpo.

Resposta de sucesso: `200`

```json
{
  "id": "d2b6f0a4-8c15-4e7b-9a3d-6f1c2b8e5a90",
  "name": "Ana",
  "phone": "+5500900000001",
  "created_at": "2026-12-01T14:00:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `401` | `not_authenticated` | sem sessão válida |

```json
{
  "error": {
    "code": "not_authenticated",
    "message": "Entre na sua conta para continuar.",
    "fields": []
  }
}
```

### POST /auth/password

Troca a senha de quem está logado.

- Autenticação: [sessão](#sessão)

Requisição

```json
{ "current_password": "frase ficticia para exemplo", "new_password": "outra frase de exemplo" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `current_password` | texto | sim | até 128 |
| `new_password` | texto | sim | [regras de senha](#senha) |

Resposta de sucesso: `204`. Encerra **todas** as sessões da conta e devolve o cookie de uma
sessão nova. O código de recuperação continua o mesmo.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | campo inválido; `same_password` em `new_password` igual à atual |
| `401` | `invalid_credentials` | `current_password` errada |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

```json
{
  "error": {
    "code": "invalid_credentials",
    "message": "A senha atual não confere.",
    "fields": []
  }
}
```

### POST /auth/recover

Define uma senha nova com o código de recuperação.

- Autenticação: não

Requisição

```json
{
  "phone": "+5500900000001",
  "recovery_code": "7K3QF-9XH2M-4TBDA-0WNPR",
  "new_password": "outra frase de exemplo"
}
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `phone` | texto | sim | até 40 caracteres |
| `recovery_code` | texto | sim | até 40 caracteres; [código](#código-de-recuperação) |
| `new_password` | texto | sim | [regras de senha](#senha) |

Resposta de sucesso: `200`, com o cookie de uma sessão nova e **outro código**. As sessões
anteriores são encerradas.

```json
{
  "user": {
    "id": "d2b6f0a4-8c15-4e7b-9a3d-6f1c2b8e5a90",
    "name": "Ana",
    "phone": "+5500900000001",
    "created_at": "2026-12-01T14:00:00Z"
  },
  "recovery_code": "7K3QF-9XH2M-4TBDA-0WNPR"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | campo inválido, inclusive a senha nova |
| `401` | `invalid_credentials` | telefone sem conta, código errado ou já usado |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

```json
{
  "error": {
    "code": "invalid_credentials",
    "message": "Telefone ou código incorretos.",
    "fields": []
  }
}
```

### POST /auth/recovery-code

Gera outro código de recuperação e invalida o anterior.

- Autenticação: [sessão](#sessão)

Requisição

```json
{ "password": "frase ficticia para exemplo" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `password` | texto | sim | senha atual |

Resposta de sucesso: `200`

```json
{ "recovery_code": "2MZ8D-QW4KT-9BXHC-6JPN1" }
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | campo inválido |
| `401` | `invalid_credentials` | `password` errada |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

### POST /auth/migrate

Atualiza, uma única vez, uma conta criada com e-mail.

- Autenticação: não

Requisição

```json
{
  "email": "ana@exemplo.com",
  "password": "senha antiga",
  "name": "Ana",
  "phone": "+5500900000001",
  "new_password": "frase ficticia para exemplo"
}
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `email` | texto | sim | até 254; sem os espaços das pontas e em minúsculas |
| `password` | texto | sim | senha atual, até 128 |
| `name` | texto | sim | até 50 |
| `phone` | texto | sim | [telefone](#telefone) |
| `new_password` | texto | sim | [regras de senha](#senha) |

Resposta de sucesso: `200`, com o cookie de uma sessão nova e o código de recuperação. As
sessões anteriores são encerradas. A partir daí o e-mail não serve mais para entrar.

```json
{
  "user": {
    "id": "d2b6f0a4-8c15-4e7b-9a3d-6f1c2b8e5a90",
    "name": "Ana",
    "phone": "+5500900000001",
    "created_at": "2026-12-01T14:00:00Z"
  },
  "recovery_code": "7K3QF-9XH2M-4TBDA-0WNPR"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | campo inválido; `same_password` em `new_password` igual à atual |
| `401` | `invalid_credentials` | e-mail ou senha errados, ou conta já atualizada |
| `409` | `phone_taken` | o telefone é de outra conta |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

### GET /groups/{group_id}/invites

Lista os convites pendentes, do mais novo para o mais antigo (`created_at`
decrescente; empate por `id`).

- Autenticação: [sessão](#sessão); somente o [líder](#acesso-aos-grupos)

Requisição sem corpo.

Resposta de sucesso: `200`, sem o token

```json
{
  "items": [
    {
      "id": "6b2d9f41-3a57-4c8e-9d10-7e4a2c5b8f36",
      "name": "Bia",
      "phone": "+5500900000002",
      "participant_id": null,
      "created_at": "2026-12-01T15:00:00Z",
      "expires_at": "2026-12-08T15:00:00Z"
    }
  ]
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `403` | `owner_required` | não é o líder |
| `404` | `group_not_found` | grupo inexistente ou sem acesso |

### POST /groups/{group_id}/invites

Cria um [convite](#convite).

- Autenticação: [sessão](#sessão); somente o [líder](#acesso-aos-grupos)

Requisição

```json
{ "name": "Bia", "phone": "+5500900000002" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo do líder |
| `name` | texto | sim | [regras para nomes](#regras-para-nomes), até 50 |
| `phone` | texto | sim | [telefone](#telefone) |
| `participant_id` | UUID | não | participante do grupo sem conta |

Resposta de sucesso: `201`, com o `token`

```json
{
  "id": "6b2d9f41-3a57-4c8e-9d10-7e4a2c5b8f36",
  "name": "Bia",
  "phone": "+5500900000002",
  "participant_id": null,
  "created_at": "2026-12-01T15:00:00Z",
  "expires_at": "2026-12-08T15:00:00Z",
  "token": "exemplo-de-token-que-so-aparece-uma-vez"
}
```

O nome só é conferido ao aceitar: quem volta ao grupo mantém o próprio nome.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | campo inválido; `participant_id` de fora do grupo (`not_in_group`) |
| `403` | `owner_required` | não é o líder |
| `404` | `group_not_found` | grupo inexistente ou sem acesso |
| `409` | `participant_has_account` | o participante já tem conta |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

### DELETE /groups/{group_id}/invites/{invite_id}

Revoga um convite pendente. O registro fica guardado.

- Autenticação: [sessão](#sessão); somente o [líder](#acesso-aos-grupos)

Requisição sem corpo.

Resposta de sucesso: `204`.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador inválido |
| `403` | `owner_required` | não é o líder |
| `404` | `group_not_found` | grupo inexistente ou sem acesso |
| `404` | `invite_not_found` | não há convite pendente com esse `id` no grupo |

### POST /invites/preview

Mostra para que serve um convite, antes de entrar ou se cadastrar.

- Autenticação: não

Requisição

```json
{ "token": "exemplo-de-token-que-so-aparece-uma-vez" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `token` | texto | sim | até 100 caracteres |

Resposta de sucesso: `200`

```json
{
  "group_name": "Viagem de férias",
  "inviter_name": "Ana",
  "name": "Bia",
  "expires_at": "2026-12-08T15:00:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | campo inválido |
| `404` | `invite_not_found` | convite inválido, vencido, usado ou revogado |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

```json
{
  "error": {
    "code": "invite_not_found",
    "message": "Convite inválido, vencido ou já usado.",
    "fields": []
  }
}
```

### POST /invites/accept

Aceita um convite: a conta passa a participar do grupo.

- Autenticação: [sessão](#sessão)

Requisição

```json
{ "token": "exemplo-de-token-que-so-aparece-uma-vez", "name": "Beatriz" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `token` | texto | sim | até 100 caracteres |
| `name` | texto | não | como quer aparecer, até 50 |

A API confere, nesta ordem: o convite, o telefone da conta, se ela já participa e o nome.
Sem `name`, vale o do convite; quem volta ao grupo mantém o nome que tinha. Em um `403` ou `409`, o
convite continua pendente.

Resposta de sucesso: `200`, com o [Group](#group)

```json
{
  "id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Viagem de férias",
  "created_at": "2026-12-01T14:30:00Z",
  "role": "member"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | campo inválido |
| `404` | `invite_not_found` | convite inválido, vencido, usado ou revogado |
| `403` | `invite_phone_mismatch` | o telefone da conta não é o convidado |
| `409` | `already_participant` | a conta já participa |
| `409` | `participant_name_taken` | escolha outro `name` |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

```json
{
  "error": {
    "code": "invite_phone_mismatch",
    "message": "Este convite é para outro número de telefone.",
    "fields": []
  }
}
```

### GET /claims

Lista os grupos [anteriores](#contas-e-grupos-anteriores) em que a conta era dona e que ainda não têm
líder, com os participantes sem conta de cada um.

- Autenticação: [sessão](#sessão)

Requisição sem corpo.

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
      "group_name": "Viagem de férias",
      "participants": [
        { "id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35", "name": "Ana" }
      ]
    }
  ]
}
```

### POST /claims/{group_id}

Assume a liderança de um grupo pendente.

- Autenticação: [sessão](#sessão)

Requisição

```json
{ "participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo pendente da conta |
| `participant_id` | UUID | não | quem a pessoa é; ausente, cria um participante |
| `name` | texto | não | nome com que fica, até 50 |

Sem `participant_id`, o participante novo usa o `name` enviado ou o nome da conta.

Resposta de sucesso: `200`

```json
{
  "id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Viagem de férias",
  "created_at": "2026-12-01T14:30:00Z",
  "role": "owner"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | campo inválido; `participant_id` de fora do grupo (`not_in_group`) |
| `404` | `claim_not_found` | a conta não tem esse grupo pendente |
| `409` | `participant_has_account` | o participante já tem conta |
| `409` | `participant_name_taken` | escolha outro `name` ou o participante certo |

### POST /groups

Cria um grupo. Quem cria é o líder e o primeiro participante, com o nome da conta.

- Autenticação: [sessão](#sessão); quem cria é o líder

Requisição

```json
{ "name": "Viagem de férias" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `name` | texto | sim | [regras para nomes](#regras-para-nomes), até 80 |

Resposta de sucesso: `201`

```json
{
  "id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Viagem de férias",
  "created_at": "2026-12-01T14:30:00Z",
  "role": "owner"
}
```

Grupos podem ter o mesmo nome. Repetir a requisição cria outro grupo: a tela desabilita o
botão enquanto envia.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | corpo ou `name` inválido |

### GET /groups

Lista os grupos da conta, do mais novo para o mais antigo (`created_at` decrescente;
empate por `id`).

- Autenticação: [sessão](#sessão); só os grupos da conta

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
      "name": "Viagem de férias",
      "created_at": "2026-12-01T14:30:00Z",
      "role": "owner"
    }
  ]
}
```

Não há rota para um grupo só: a tela obtém o nome do grupo nesta lista.

### PUT /groups/{group_id}

Muda o nome do grupo.

- Autenticação: [sessão](#sessão); somente o [líder](#acesso-aos-grupos)

Requisição

```json
{ "name": "Viagem de julho" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo do líder |
| `name` | texto | sim | [regras para nomes](#regras-para-nomes), até 80 |

Resposta de sucesso: `200`

```json
{
  "id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Viagem de julho",
  "created_at": "2026-12-01T14:30:00Z",
  "role": "owner"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id`, corpo ou `name` inválido |
| `403` | `owner_required` | quem pediu não é o líder |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |

### DELETE /groups/{group_id}

[Exclui](#grupo) o grupo, sem apagar os dados.

- Autenticação: [sessão](#sessão); somente o [líder](#acesso-aos-grupos)

Requisição sem corpo. Resposta de sucesso: `204`. Repetir responde `404`.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `403` | `owner_required` | quem pediu não é o líder |
| `404` | `group_not_found` | o grupo não existe, já foi excluído ou a conta não tem acesso |

### GET /groups/{group_id}/participants

Lista os participantes do grupo, ativos e inativos, na ordem de inclusão (`created_at`
crescente; empate por `id`).

- Autenticação: [sessão](#sessão); [participante](#acesso-aos-grupos)

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
      "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
      "name": "Ana",
      "role": "owner",
      "active": true,
      "has_account": true,
      "created_at": "2026-12-01T14:31:00Z"
    }
  ]
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |

Corpo do `404`:

```json
{
  "error": {
    "code": "group_not_found",
    "message": "Grupo não encontrado.",
    "fields": []
  }
}
```

### PUT /groups/{group_id}/participants/{participant_id}

Muda o nome de um participante.

- Autenticação: [sessão](#sessão); somente o [líder](#acesso-aos-grupos)

Requisição

```json
{ "name": "Ana Paula" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo do líder |
| `participant_id` (caminho) | UUID | sim | participante do grupo |
| `name` | texto | sim | [regras para nomes](#regras-para-nomes), até 50; único no grupo |

Resposta de sucesso: `200`

```json
{
  "id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Ana Paula",
  "role": "owner",
  "active": true,
  "has_account": true,
  "created_at": "2026-12-01T14:31:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador, corpo ou `name` inválido |
| `403` | `owner_required` | quem pediu não é o líder |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `participant_not_found` | o participante não existe nesse grupo |
| `409` | `participant_name_taken` | outro participante já usa o nome |

### DELETE /groups/{group_id}/participants/{participant_id}

[Remove](#remover-ou-sair) um participante, ou sai do grupo.

- Autenticação: [sessão](#sessão); o líder remove os outros, e cada pessoa pode remover a si mesma

Requisição sem corpo.

Resposta de sucesso: `204`, sem corpo, quando o participante é apagado; ou `200`, quando
ele fica inativo:

```json
{
  "id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Bia",
  "role": "member",
  "active": false,
  "has_account": true,
  "created_at": "2026-12-01T14:32:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador inválido |
| `403` | `owner_required` | alguém tentou remover outra pessoa |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `participant_not_found` | o participante não existe nesse grupo |
| `409` | `owner_cannot_leave` | o líder pediu a própria remoção |

```json
{
  "error": {
    "code": "owner_cannot_leave",
    "message": "O líder não pode sair do grupo nem ser removido.",
    "fields": []
  }
}
```

### POST /groups/{group_id}/expenses

Lança uma despesa no grupo e calcula a parte de cada pessoa.

- Autenticação: [sessão](#sessão); [participante](#acesso-aos-grupos)

Requisição, dividindo com todos:

```json
{
  "description": "Mercado",
  "amount_cents": 1000,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35"
}
```

Requisição, dividindo só com algumas pessoas:

```json
{
  "description": "Mercado",
  "amount_cents": 1000,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "split_between_ids": [
    "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
    "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64"
  ]
}
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo existente |
| `description` | texto | sim | [descrição](#descrição), até 100 |
| `amount_cents` | inteiro | sim | [valor](#valor), de 1 a 100000000 |
| `paid_by_id` | UUID | sim | [participante do grupo](#quem-pagou) |
| `split_between_ids` | lista de UUID | não | [entre quem dividir](#entre-quem-dividir) |

Resposta de sucesso: `201`. Exemplo da primeira requisição, em um grupo com três
participantes:

```json
{
  "id": "9a4e6b20-1c5d-4f87-b3a9-0d2e8c6f4a17",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "description": "Mercado",
  "amount_cents": 1000,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "shares": [
    { "participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35", "share_cents": 334 },
    { "participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64", "share_cents": 333 },
    { "participant_id": "e5f1b3a8-7c26-4d90-9b4e-1a8d6c0f2e73", "share_cents": 333 }
  ],
  "created_at": "2026-12-01T14:32:00Z",
  "version": 1
}
```

Repetir a requisição lança outra despesa; a repetida pode ser
[excluída](#exclusão). A tela trava o botão enquanto envia. Se não houver resposta, ela mantém o
formulário preenchido, recarrega a lista e só então permite reenviar, pedindo para
conferir se a despesa já entrou.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id`, corpo ou campo inválido; participante fora do grupo |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |

Um grupo sem participantes não aceita despesas: `paid_by_id` não pertence a ele
(`not_in_group`).

Corpo do `400` com dois participantes de fora do grupo:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Dados inválidos.",
    "fields": [
      {
        "field": "paid_by_id",
        "code": "not_in_group",
        "message": "Quem pagou precisa ser participante do grupo."
      },
      {
        "field": "split_between_ids",
        "code": "not_in_group",
        "message": "Escolha somente participantes do grupo."
      }
    ]
  }
}
```

### GET /groups/{group_id}/expenses

Lista as despesas do grupo, com a parte de cada pessoa, da mais nova para a mais antiga
(`created_at` decrescente; empate por `id`).

- Autenticação: [sessão](#sessão); [participante](#acesso-aos-grupos)

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "id": "7c3d1f84-5a92-4e0b-8c67-2f9b4d1a6e35",
      "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
      "description": "Táxi",
      "amount_cents": 2500,
      "paid_by_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
      "shares": [
        { "participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35", "share_cents": 1250 },
        { "participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64", "share_cents": 1250 }
      ],
      "created_at": "2026-12-01T14:33:00Z",
      "version": 1
    }
  ]
}
```

Os nomes vêm de
[`GET /groups/{group_id}/participants`](#get-groupsgroup_idparticipants). Se aparecer um
`id` desconhecido, a tela recarrega os participantes.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |

### PUT /groups/{group_id}/expenses/{expense_id}

Substitui os dados de uma despesa e recalcula as partes.

- Autenticação: [sessão](#sessão); [participante](#acesso-aos-grupos)

Requisição, mantendo as mesmas pessoas na divisão:

```json
{
  "description": "Mercado do mês",
  "amount_cents": 1200,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "version": 1
}
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo existente |
| `expense_id` (caminho) | UUID | sim | despesa do grupo |
| `description` | texto | sim | [descrição](#descrição), até 100 |
| `amount_cents` | inteiro | sim | [valor](#valor), de 1 a 100000000 |
| `paid_by_id` | UUID | sim | [participante do grupo](#quem-pagou) |
| `split_between_ids` | lista de UUID | não | [regras da edição](#edição) |
| `version` | inteiro | sim | [versão](#versão) atual da despesa |

Resposta de sucesso: `200`, com a despesa atualizada

```json
{
  "id": "9a4e6b20-1c5d-4f87-b3a9-0d2e8c6f4a17",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "description": "Mercado do mês",
  "amount_cents": 1200,
  "paid_by_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "shares": [
    { "participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35", "share_cents": 400 },
    { "participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64", "share_cents": 400 },
    { "participant_id": "e5f1b3a8-7c26-4d90-9b4e-1a8d6c0f2e73", "share_cents": 400 }
  ],
  "created_at": "2026-12-01T14:32:00Z",
  "version": 2
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador, corpo ou campo inválido; participante fora do grupo |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `expense_not_found` | a despesa não existe nesse grupo |
| `409` | `expense_changed` | a `version` enviada não é a atual |

Corpo do `409`:

```json
{
  "error": {
    "code": "expense_changed",
    "message": "A despesa foi alterada. Recarregue e tente de novo.",
    "fields": []
  }
}
```

Não há rota para ler uma despesa só: `GET` neste endereço responde `405`.

### DELETE /groups/{group_id}/expenses/{expense_id}

Exclui uma despesa e as partes dela.

- Autenticação: [sessão](#sessão); [participante](#acesso-aos-grupos)

Requisição, sem corpo:

```text
DELETE /groups/3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10/expenses/9a4e6b20-1c5d-4f87-b3a9-0d2e8c6f4a17?version=2
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo existente |
| `expense_id` (caminho) | UUID | sim | despesa do grupo |
| `version` (consulta) | inteiro | sim | [versão](#versão) atual da despesa |

| Consulta | Resultado |
| --- | --- |
| `?version=2` | aceito |
| sem `version` | `400`, `required` |
| `?version=`, `?version=abc` ou `?version=1.5` | `400`, `invalid_type` |
| `?version=0` ou `?version=2147483648` | `400`, `out_of_range` |

Resposta de sucesso: `204`, sem corpo. A tela não deve tentar ler JSON nessa resposta.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador ou `version` inválido ou ausente |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `expense_not_found` | a despesa não existe nesse grupo, ou já foi excluída |
| `409` | `expense_changed` | a `version` enviada não é a atual |

Corpo do `404` da despesa:

```json
{
  "error": {
    "code": "expense_not_found",
    "message": "Despesa não encontrada.",
    "fields": []
  }
}
```

### GET /groups/{group_id}/balances

Mostra o [saldo](#saldos) de cada participante e as transferências sugeridas.

- Autenticação: [sessão](#sessão); [participante](#acesso-aos-grupos)

Resposta de sucesso: `200`. Por trazer duas listas, não usa `{"items": [...]}`.
`balances` traz todos os participantes do grupo, na ordem de inclusão. Exemplo com duas despesas: `1000`, paga por A e dividida por A, B e C; e
`2500`, paga por B e dividida por A e B.

```json
{
  "balances": [
    {
      "participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
      "paid_cents": 1000,
      "share_cents": 1584,
      "sent_cents": 0,
      "received_cents": 0,
      "balance_cents": -584
    },
    {
      "participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
      "paid_cents": 2500,
      "share_cents": 1583,
      "sent_cents": 0,
      "received_cents": 0,
      "balance_cents": 917
    },
    {
      "participant_id": "e5f1b3a8-7c26-4d90-9b4e-1a8d6c0f2e73",
      "paid_cents": 0,
      "share_cents": 333,
      "sent_cents": 0,
      "received_cents": 0,
      "balance_cents": -333
    }
  ],
  "transfers": [
    {
      "from_participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
      "to_participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
      "amount_cents": 584
    },
    {
      "from_participant_id": "e5f1b3a8-7c26-4d90-9b4e-1a8d6c0f2e73",
      "to_participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
      "amount_cents": 333
    }
  ]
}
```

Grupo sem participantes: as duas listas vazias. Grupo sem despesas: saldos `0` e
`transfers` vazia.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |

### GET /groups/{group_id}/payments

Lista os pagamentos do grupo, inclusive os desfeitos, do mais novo para o mais antigo
(`created_at` decrescente; empate por `id`).

- Autenticação: [sessão](#sessão); [participante](#acesso-aos-grupos)

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "id": "5e1a9c73-4b28-4f6d-a0c1-8d3b7e2f9a54",
      "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
      "from_participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
      "to_participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
      "amount_cents": 584,
      "created_at": "2026-12-01T15:00:00Z",
      "canceled_at": null
    }
  ]
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |

### POST /groups/{group_id}/payments

Registra um [pagamento](#pagamentos) entre dois participantes.

- Autenticação: [sessão](#sessão); [participante](#acesso-aos-grupos)

Requisição

```json
{
  "from_participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "to_participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
  "amount_cents": 584
}
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo da conta |
| `from_participant_id` | UUID | sim | participante do grupo |
| `to_participant_id` | UUID | sim | outro participante do grupo |
| `amount_cents` | inteiro | sim | [valor](#valor), de 1 a 100000000, até o que está em aberto |

`same_participant` vem no campo `to_participant_id`, na conferência de formato.
Participante de fora do grupo: `not_in_group` no campo correspondente.

Resposta de sucesso: `201`

```json
{
  "id": "5e1a9c73-4b28-4f6d-a0c1-8d3b7e2f9a54",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "from_participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "to_participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
  "amount_cents": 584,
  "created_at": "2026-12-01T15:00:00Z",
  "canceled_at": null
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador, corpo ou campo inválido; mesma pessoa; participante fora do grupo |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `409` | `payment_exceeds_balance` | passa do que quem paga deve ou do que quem recebe tem a receber |

```json
{
  "error": {
    "code": "payment_exceeds_balance",
    "message": "O valor passa do que está em aberto entre essas pessoas.",
    "fields": []
  }
}
```

### POST /groups/{group_id}/payments/{payment_id}/cancel

Desfaz um pagamento.

- Autenticação: [sessão](#sessão); [participante](#acesso-aos-grupos)

Requisição sem corpo. Resposta de sucesso: `200`, com o pagamento. Se já estava desfeito,
nada muda e `canceled_at` continua o mesmo.

```json
{
  "id": "5e1a9c73-4b28-4f6d-a0c1-8d3b7e2f9a54",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "from_participant_id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "to_participant_id": "c2a7e915-4d38-4b6f-8a01-5e9c3f7b2d64",
  "amount_cents": 584,
  "created_at": "2026-12-01T15:00:00Z",
  "canceled_at": "2026-12-01T15:05:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador inválido |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `payment_not_found` | o pagamento não existe nesse grupo |

```json
{
  "error": {
    "code": "payment_not_found",
    "message": "Pagamento não encontrado.",
    "fields": []
  }
}
```

<!--
Modelo para cada rota nova. Copie para a seção "Rotas" e inclua na tabela do início.

### MÉTODO /caminho

Descrição em uma frase.

- Autenticação: sim | não

Requisição

```json
{}
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |

Resposta de sucesso: `código`

```json
{}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
-->

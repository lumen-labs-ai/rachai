# Contrato da API

Fonte da verdade para rotas, payloads e erros. O contrato de uma funcionalidade é escrito
aqui antes da implementação.

| Rota | Situação |
| --- | --- |
| `GET /health` | implementada |
| [`POST /groups`](#post-groups) | implementada |
| [`GET /groups`](#get-groups) | implementada |
| [`POST /groups/{group_id}/participants`](#post-groupsgroup_idparticipants) | implementada |
| [`GET /groups/{group_id}/participants`](#get-groupsgroup_idparticipants) | implementada |
| [`POST /groups/{group_id}/expenses`](#post-groupsgroup_idexpenses) | implementada |
| [`GET /groups/{group_id}/expenses`](#get-groupsgroup_idexpenses) | implementada |
| [`PUT /groups/{group_id}/expenses/{expense_id}`](#put-groupsgroup_idexpensesexpense_id) | implementada |
| [`DELETE /groups/{group_id}/expenses/{expense_id}`](#delete-groupsgroup_idexpensesexpense_id) | implementada |
| [`GET /groups/{group_id}/balances`](#get-groupsgroup_idbalances) | implementada |
| [`POST /auth/register`](#post-authregister) | contrato, ainda não implementada |
| [`POST /auth/login`](#post-authlogin) | contrato, ainda não implementada |
| [`POST /auth/logout`](#post-authlogout) | contrato, ainda não implementada |
| [`GET /auth/me`](#get-authme) | contrato, ainda não implementada |
| [`GET /groups/{group_id}/members`](#get-groupsgroup_idmembers) | contrato, ainda não implementada |
| [`POST /groups/{group_id}/members`](#post-groupsgroup_idmembers) | contrato, ainda não implementada |
| [`DELETE /groups/{group_id}/members/{user_id}`](#delete-groupsgroup_idmembersuser_id) | contrato, ainda não implementada |
| [`PUT /groups/{group_id}`](#put-groupsgroup_id) | contrato, ainda não implementada |
| [`DELETE /groups/{group_id}`](#delete-groupsgroup_id) | contrato, ainda não implementada |
| [`PUT /groups/{group_id}/participants/{participant_id}`](#put-groupsgroup_idparticipantsparticipant_id) | contrato, ainda não implementada |
| [`DELETE /groups/{group_id}/participants/{participant_id}`](#delete-groupsgroup_idparticipantsparticipant_id) | contrato, ainda não implementada |
| [`GET /groups/{group_id}/payments`](#get-groupsgroup_idpayments) | contrato, ainda não implementada |
| [`POST /groups/{group_id}/payments`](#post-groupsgroup_idpayments) | contrato, ainda não implementada |
| [`POST /groups/{group_id}/payments/{payment_id}/cancel`](#post-groupsgroup_idpaymentspayment_idcancel) | contrato, ainda não implementada |

Também ainda não implementados, nas rotas que já existem: a [sessão](#sessão)
obrigatória, o [acesso por grupo](#acesso-aos-grupos), o campo `role` do
[grupo](#group), a [conferência de origem](#origem-das-requisições) e os campos
`sent_cents` e `received_cents` do [saldo](#balance).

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

E-mail e senha, com sessão em cookie, sem serviço externo
([ADR 0008](adr/0008-autenticacao-com-sessao.md)). Não há confirmação de e-mail, troca
nem recuperação de senha: quem esquece a senha perde o acesso à conta. Continua valendo o
uso somente local, com contas e dados fictícios.

Sem sessão, só respondem `GET /health`, a documentação em `/docs`,
`POST /auth/register`, `POST /auth/login` e `POST /auth/logout`. Todas as outras rotas
respondem `401` (`not_authenticated`).

### Contas

| Campo | Regras no cadastro |
| --- | --- |
| `email` | texto; sem os espaços das pontas e em minúsculas; só ASCII, até 254 caracteres, no formato `^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$`; único |
| `password` | texto de **15** a **128** caracteres (code points), depois de normalizado em Unicode NFC |

- A senha não é aparada, aceita espaços e qualquer caractere visível, e não tem regra de
  composição. Só espaços é `required`; caractere de controle ou surrogate é
  `invalid_characters`.
- Guardada somente como hash Argon2id. A API nunca devolve nem registra a senha.
- O mínimo de 15 é o do
  [NIST SP 800-63B, seção 3.1.1.2](https://pages.nist.gov/800-63-4/sp800-63b/authenticators),
  para senha usada como único fator. A mesma seção também exige recusar senhas comuns ou
  vazadas, por uma lista de bloqueio, o que o Rachaí **ainda não faz**.
- No login e na adição de membro, o e-mail passa pela mesma limpeza (espaços e
  minúsculas).

| Enviado | No cadastro |
| --- | --- |
| `"email": "  Ana@Exemplo.com "` | aceito como `ana@exemplo.com` |
| `"email": "ana@exemplo"` ou `"joão@exemplo.com"` | `400`, `invalid_format` |
| senha com 14 caracteres | `400`, `too_short` |
| senha com 15 ou com 128 | aceita |
| senha com 129 | `400`, `too_long` |

### Sessão

O cadastro e o login criam uma sessão e respondem com o cookie:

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
- Cookie ausente, desconhecido, encerrado ou vencido: `401` (`not_authenticated`).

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
| login que falha | e-mail e IP juntos | 5 em 15 minutos |
| login que falha | IP | 50 em 15 minutos |
| cadastro (toda tentativa com formato válido) | IP | 20 em 1 hora |
| adicionar membro (toda tentativa do dono) | conta | 30 em 1 hora |

- Acima do limite: `429` (`too_many_attempts`), com `Retry-After` em segundos. No login, a
  senha nem é conferida, mesmo que esteja certa.
- A janela é móvel. Um login correto zera a contagem daquele e-mail e IP. Tentativas
  recusadas com `429` não contam.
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

- Login: e-mail inexistente e senha errada têm a mesma resposta, e a API faz o cálculo do
  hash nos dois casos, para o tempo não entregar a diferença.
- Cadastro (`email_taken`) e adição de membro (`user_not_found`) mostram se um e-mail tem
  conta. É inevitável sem envio de e-mail; o limite de tentativas reduz a varredura.
- Sem confirmação de e-mail, **qualquer pessoa pode criar a conta de um e-mail que não é
  dela**. O dono deve combinar com a pessoa antes de adicioná-la.
- Logs não registram senha, token, cookie nem e-mail.

### Modo celular

No modo celular o acesso é por **HTTP, sem criptografia**: senha e cookie trafegam
legíveis pela rede, e quem estiver nela pode capturá-los e usar a conta. Recomendação: usar
só em rede doméstica de confiança, **somente com contas e dados fictícios**, com senha que
não é usada em nenhum outro lugar, e desligar depois do teste. Uso real exige HTTPS, que
terá um ADR próprio.

O `docker-compose.yml` passa a definir, com o login, `SESSION_COOKIE_SECURE=false`, porque
o ambiente local é HTTP, e o modo celular, aplicado por cima dele, **herda esse valor**. Com `Secure`, o
navegador não grava o cookie em HTTP fora de `localhost`, e o login pelo IP da rede não
funcionaria. Fora desse ambiente local, vale o padrão, com `Secure`.

### Na tela

- Envie as requisições com `credentials: 'include'`. Não guarde senha nem token no
  `localStorage`, no `sessionStorage` ou em outro lugar.
- Ao abrir, consulte `GET /auth/me`. Em qualquer `401` `not_authenticated`, vá para a tela
  de entrar e, depois, volte para a tela pedida.
- Ao entrar e ao sair, **limpe os dados em cache**, para uma conta não ver os da outra.
- Campos com `autocomplete` (`email`, `current-password`, `new-password`) e que aceitam
  colar, para funcionar com gerenciador de senhas.

## Acesso aos grupos

Quem cria o grupo é o **dono**. O dono adiciona, pelo e-mail, contas já cadastradas, que
passam a ser **membros** ([ADR 0009](adr/0009-acesso-por-grupo.md)). Cada grupo tem no
máximo um dono. Membro (uma conta) e participante (um nome na divisão) são coisas
separadas: adicionar um membro não cria participante.

| Ação no grupo | Membro | Dono |
| --- | --- | --- |
| ver grupo, participantes, despesas, saldos e membros | sim | sim |
| adicionar participante | sim | sim |
| lançar, editar e excluir despesa | sim | sim |
| adicionar e remover membro | não | sim |
| sair do grupo | sim | não |
| registrar e desfazer pagamento | sim | sim |
| renomear e excluir o grupo | não | sim |
| editar e excluir participante | não | sim |

- `GET /groups` traz só os grupos em que a conta é dona ou membro.
- Grupo que não existe e grupo sem acesso respondem igual: `404` (`group_not_found`). Isso
  vale para todas as rotas abaixo de `/groups/{group_id}`.
- Ação só do dono pedida por um membro: `403` (`owner_required`).
- Remover um membro tira o acesso na requisição seguinte. Participantes e despesas não
  mudam.

### Grupos anteriores ao login

Os grupos criados antes do login ficam **sem dono e sem membros**: nada é apagado, mas
ninguém os vê. Quem administra o computador pode atribuí-los a uma conta já cadastrada:

```bash
docker compose exec api python -m app.assign_groups --email conta@exemplo.com
```

O comando torna a conta dona de **todos** os grupos sem dono (ou de um só, com
`--group-id`), mostra quantos mudaram e não altera grupo que já tem dono. Repetir não muda
nada. E-mail sem conta: termina com erro, sem alterar. O comando não apaga nada.

Ele é **executado somente à mão**: migração, subida do Compose, script ou CI nunca o chamam.
Ninguém o executa sobre os dados do dono do projeto sem a aprovação dele. Testes do comando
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
| `401` | `invalid_credentials` | e-mail ou senha errados no login |
| `403` | `origin_not_allowed` | [origem](#origem-das-requisições) não aceita |
| `403` | `owner_required` | só o dono do grupo pode fazer |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `user_not_found` | não há conta com o e-mail informado |
| `404` | `member_not_found` | a conta não é membro do grupo |
| `404` | `expense_not_found` | a despesa não existe no grupo |
| `404` | `participant_not_found` | o participante não existe no grupo |
| `404` | `payment_not_found` | o pagamento não existe no grupo |
| `404` | `not_found` | a rota não existe |
| `405` | `method_not_allowed` | método não aceito na rota |
| `409` | `participant_name_taken` | já há participante com esse nome no grupo |
| `409` | `email_taken` | já há conta com o e-mail |
| `409` | `already_member` | a conta já é dona ou membro do grupo |
| `409` | `owner_cannot_leave` | o dono não pode sair nem ser removido |
| `409` | `expense_changed` | a despesa mudou depois da `version` enviada |
| `409` | `participant_in_use` | o participante está em despesa ou pagamento |
| `409` | `payment_exceeds_balance` | o pagamento passa do que está em aberto |
| `413` | `payload_too_large` | [corpo grande demais](#limites-de-tamanho) |
| `429` | `too_many_attempts` | [limite de tentativas](#limite-de-tentativas) |
| `500` | `internal_error` | falha inesperada; sem detalhes internos |

O formato vale também para os erros que o FastAPI gera sozinho. Erro de validação, que no
FastAPI seria `422`, responde `400` nesta API (inclusive na documentação em `/docs`).
Falha de rede ou resposta fora deste formato (pode ocorrer em um `500`): a tela mostra uma
mensagem genérica e permite tentar de novo.

### Erros de campo (`400`)

`field` é o nome do campo do corpo ou do parâmetro (`group_id`, `expense_id`, `user_id`,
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
| `invalid_format` | identificador que não é um UUID, ou e-mail fora do formato |
| `out_of_range` | número fora dos limites |
| `duplicate` | item repetido em uma lista |
| `not_in_group` | participante que não existe no grupo |
| `same_participant` | quem paga e quem recebe são a mesma pessoa |

Ordem de verificação da requisição:

1. tamanho do corpo (`413`);
2. origem, nas requisições que mudam dados (`403`);
3. sessão, nas rotas que a exigem (`401`);
4. formato dos campos e parâmetros (`400`);
5. limite de tentativas, no cadastro e no login (`429`);
6. o grupo existe e a conta tem acesso (`404`);
7. papel da conta no grupo (`403`);
8. limite de tentativas, na adição de membro (`429`);
9. o item citado existe: despesa, participante, pagamento, membro ou conta (`404`);
10. participantes citados no corpo pertencem ao grupo (`400`, `not_in_group`);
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

Valem para o `name` de grupo e de participante. A API aplica nesta ordem:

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
   **50** para participante (`too_long`).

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

`paid_by_id` é o `id` de um participante do grupo. Quem pagou não precisa estar na
divisão.

### Entre quem dividir

`split_between_ids` é opcional:

- **ausente:** todos os participantes que o grupo tem no momento;
- **presente:** de 1 a 500 `id`s de participantes do grupo, sem repetição.

`null` e `[]` são erro (`required`), para ninguém dividir com todos por engano. O limite de
500 vale para a lista enviada, não para o tamanho do grupo. A API confere nesta ordem e
devolve só o primeiro erro do campo:

1. é uma lista (`invalid_type`; `null` é `required`);
2. não está vazia (`required`);
3. tem no máximo 500 itens (`too_long`);
4. item a item, na ordem enviada: é um texto (`invalid_type`) com um UUID
   (`invalid_format`);
5. não há repetidos, comparando os UUIDs sem diferenciar maiúsculas (`duplicate`);
6. depois de confirmado o grupo, todos pertencem a ele (`not_in_group`).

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

Somente o [dono](#acesso-aos-grupos). Decisões no
[ADR 0011](adr/0011-editar-e-excluir-grupos-e-participantes.md).

### Grupo

- Editar muda o nome, com as [regras para nomes](#regras-para-nomes). Não há versão: vale a
  última mudança.
- Excluir é uma **exclusão lógica**: o grupo some de `GET /groups` e todas as rotas dele
  respondem `404` `group_not_found`, para todos, inclusive o dono. Participantes, despesas,
  pagamentos e membros **ficam guardados no banco**.
- Pode ser excluído mesmo com dívidas em aberto. Não há rota para desfazer: recuperar
  exige alterar o banco, com a aprovação do dono do projeto.
- A tela pede confirmação, mostra o nome do grupo e avisa que ele some para todos.

### Participante

- Editar muda o nome, com as mesmas regras e a mesma unicidade da criação. Trocar só
  maiúsculas do próprio nome é aceito. `id` e `created_at` não mudam, então a ordem e as
  partes das despesas ficam iguais.
- Excluir apaga o participante de forma definitiva, e **só quando ele não está em uso**.
  Está em uso quem pagou uma despesa, aparece em alguma divisão (mesmo com parte `0`) ou
  está em um [pagamento](#pagamentos), como quem paga ou recebe, **mesmo desfeito**. Nesses
  casos, `409` (`participant_in_use`) e nada muda.

| Situação do participante | Excluir |
| --- | --- |
| nunca usado | `204` |
| pagou uma despesa | `409` |
| está em uma divisão com parte `0` | `409` |
| sem despesas, só em um pagamento ativo ou desfeito | `409` |
| só estava em despesas já excluídas ou editadas para tirá-lo, sem pagamentos | `204` |

Quem está em um pagamento não pode mais ser excluído, porque o registro continua guardado.

Na tela, o texto do `participant_in_use` é
"Este participante já aparece em despesas ou pagamentos".

## Pagamentos

Registram que um participante pagou outro, por fora do Rachaí: nenhum dinheiro é movido
([ADR 0010](adr/0010-pagamentos.md)). Marcar uma dívida como paga é registrar o pagamento
de uma [transferência sugerida](#transferências-sugeridas).

- `from_participant_id` pagou `amount_cents` a `to_participant_id`. Os dois são
  participantes diferentes do grupo. O valor segue as [regras do valor](#valor), de 1 a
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
| `email` | texto | em minúsculas, único |
| `created_at` | data e hora | gerada pela API |

### Member

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `user_id` | UUID | conta |
| `email` | texto | e-mail da conta |
| `role` | texto | `owner` ou `member` |
| `created_at` | data e hora | quando passou a ter acesso ao grupo |

### Participant

| Campo | Tipo | Descrição |
| --- | --- | --- |
| `id` | UUID | gerado pela API |
| `group_id` | UUID | grupo a que pertence |
| `name` | texto | 1 a 50 caracteres, único no grupo |
| `created_at` | data e hora | gerada pela API |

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
{ "email": "ana@exemplo.com", "password": "frase ficticia para exemplo" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `email` | texto | sim | [contas](#contas), até 254 |
| `password` | texto | sim | [contas](#contas), de 15 a 128 |

Resposta de sucesso: `201`, com o [cookie da sessão](#sessão)

```json
{
  "id": "d2b6f0a4-8c15-4e7b-9a3d-6f1c2b8e5a90",
  "email": "ana@exemplo.com",
  "created_at": "2026-12-01T14:00:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | corpo, e-mail ou senha inválidos |
| `409` | `email_taken` | já há conta com o e-mail |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) por IP |

```json
{
  "error": {
    "code": "email_taken",
    "message": "Já existe uma conta com esse e-mail.",
    "fields": []
  }
}
```

### POST /auth/login

Entra em uma conta.

- Autenticação: não

Requisição

```json
{ "email": "ana@exemplo.com", "password": "frase ficticia para exemplo" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `email` | texto | sim | até 254 |
| `password` | texto | sim | até 128, normalizada em NFC |

O login não aplica as regras do cadastro: e-mail fora do formato ou senha curta respondem
`401`, como qualquer credencial errada.

Resposta de sucesso: `200`, com o [cookie da sessão](#sessão) e o [User](#user)

```json
{
  "id": "d2b6f0a4-8c15-4e7b-9a3d-6f1c2b8e5a90",
  "email": "ana@exemplo.com",
  "created_at": "2026-12-01T14:00:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | corpo inválido; campo ausente, de outro tipo ou longo demais |
| `401` | `invalid_credentials` | e-mail ou senha errados |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) |

```json
{
  "error": {
    "code": "invalid_credentials",
    "message": "E-mail ou senha incorretos.",
    "fields": []
  }
}
```

### POST /auth/logout

Encerra a sessão atual.

- Autenticação: não é exigida

Requisição sem corpo. Resposta de sucesso: `204`, que encerra a sessão no servidor e manda
o navegador apagar o cookie (`Max-Age=0`). Sem sessão, ou com sessão vencida, a resposta é
a mesma.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `403` | `origin_not_allowed` | [origem](#origem-das-requisições) não aceita |

### GET /auth/me

Mostra a conta da sessão.

- Autenticação: [sessão](#sessão)

Resposta de sucesso: `200`

```json
{
  "id": "d2b6f0a4-8c15-4e7b-9a3d-6f1c2b8e5a90",
  "email": "ana@exemplo.com",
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

### GET /groups/{group_id}/members

Lista quem tem acesso ao grupo: o dono primeiro, depois os membros por ordem de entrada
(`created_at` crescente; empate por `user_id`).

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "user_id": "d2b6f0a4-8c15-4e7b-9a3d-6f1c2b8e5a90",
      "email": "ana@exemplo.com",
      "role": "owner",
      "created_at": "2026-12-01T14:30:00Z"
    }
  ]
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |

### POST /groups/{group_id}/members

Dá acesso ao grupo a uma conta cadastrada.

- Autenticação: [sessão](#sessão); somente o [dono](#acesso-aos-grupos)

Requisição

```json
{ "email": "bia@exemplo.com" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo do dono |
| `email` | texto | sim | formato de [e-mail](#contas) |

Resposta de sucesso: `201`

```json
{
  "user_id": "f4c8a1d7-2e69-4b03-8d5a-9c7e0b3f6a12",
  "email": "bia@exemplo.com",
  "role": "member",
  "created_at": "2026-12-01T14:35:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id`, corpo ou `email` inválido |
| `403` | `owner_required` | quem pediu é membro, não o dono |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `user_not_found` | não há conta com o e-mail |
| `409` | `already_member` | a conta já é dona ou membro |
| `429` | `too_many_attempts` | [limite](#limite-de-tentativas) por conta |

```json
{
  "error": {
    "code": "user_not_found",
    "message": "Não encontramos conta com esse e-mail.",
    "fields": []
  }
}
```

### DELETE /groups/{group_id}/members/{user_id}

Remove um membro, ou sai do grupo.

- Autenticação: [sessão](#sessão); o dono remove membros, e cada membro pode remover a si
  mesmo

Requisição sem corpo. Resposta de sucesso: `204`.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador inválido |
| `403` | `owner_required` | um membro tentou remover outra pessoa |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `member_not_found` | `user_id` não tem acesso ao grupo |
| `409` | `owner_cannot_leave` | o dono pediu a própria remoção |

### POST /groups

Cria um grupo, sem participantes.

- Autenticação: [sessão](#sessão); quem cria é o dono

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

- Autenticação: [sessão](#sessão); somente o [dono](#acesso-aos-grupos)

Requisição

```json
{ "name": "Viagem de julho" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo do dono |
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
| `403` | `owner_required` | quem pediu é membro, não o dono |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |

### DELETE /groups/{group_id}

[Exclui](#grupo) o grupo, sem apagar os dados.

- Autenticação: [sessão](#sessão); somente o [dono](#acesso-aos-grupos)

Requisição sem corpo. Resposta de sucesso: `204`. Repetir responde `404`.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id` não é um UUID |
| `403` | `owner_required` | quem pediu é membro, não o dono |
| `404` | `group_not_found` | o grupo não existe, já foi excluído ou a conta não tem acesso |

### POST /groups/{group_id}/participants

Adiciona um participante ao grupo, pelo nome.

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

Requisição

```json
{ "name": "Ana" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo existente |
| `name` | texto | sim | [regras para nomes](#regras-para-nomes), até 50; único no grupo |

A comparação de nomes ignora maiúsculas e minúsculas, mas diferencia acentos: com `João`
no grupo, `joão` é recusado e `Joao` é aceito. O mesmo nome pode existir em outro grupo.

A comparação é a do `lower()` do PostgreSQL, aplicada ao nome já normalizado, e quem a
garante é o [índice único](ARCHITECTURE.md#modelo-de-dados). A API não compara com outro
algoritmo: o `casefold()` do Python, por exemplo, trata `ß` como `ss`, e o `lower()` não.

Resposta de sucesso: `201`

```json
{
  "id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Ana",
  "created_at": "2026-12-01T14:31:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | `group_id`, corpo ou `name` inválido |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `409` | `participant_name_taken` | nome já usado no grupo |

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

Corpo do `409`:

```json
{
  "error": {
    "code": "participant_name_taken",
    "message": "Já existe um participante com esse nome no grupo.",
    "fields": []
  }
}
```

### GET /groups/{group_id}/participants

Lista os participantes do grupo, na ordem em que foram adicionados (`created_at`
crescente; empate por `id`).

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

Resposta de sucesso: `200`

```json
{
  "items": [
    {
      "id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
      "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
      "name": "Ana",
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

Os corpos de `400` e `404` seguem o [formato de erros](#formato-de-erros), como nos
exemplos acima.

### PUT /groups/{group_id}/participants/{participant_id}

Muda o nome de um participante.

- Autenticação: [sessão](#sessão); somente o [dono](#acesso-aos-grupos)

Requisição

```json
{ "name": "Ana Paula" }
```

| Campo | Tipo | Obrigatório | Regras |
| --- | --- | --- | --- |
| `group_id` (caminho) | UUID | sim | grupo do dono |
| `participant_id` (caminho) | UUID | sim | participante do grupo |
| `name` | texto | sim | [regras para nomes](#regras-para-nomes), até 50; único no grupo |

Resposta de sucesso: `200`

```json
{
  "id": "b81d4c77-0f3a-4e52-a6c9-7d1e9f204a35",
  "group_id": "3f0c9a2e-6a1b-4c8e-9d4f-2b7a1e5c8d10",
  "name": "Ana Paula",
  "created_at": "2026-12-01T14:31:00Z"
}
```

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador, corpo ou `name` inválido |
| `403` | `owner_required` | quem pediu é membro, não o dono |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `participant_not_found` | o participante não existe nesse grupo |
| `409` | `participant_name_taken` | outro participante já usa o nome |

### DELETE /groups/{group_id}/participants/{participant_id}

Exclui um participante que [não está em uso](#participante).

- Autenticação: [sessão](#sessão); somente o [dono](#acesso-aos-grupos)

Requisição sem corpo. Resposta de sucesso: `204`.

Erros

| Status | `code` | Quando |
| --- | --- | --- |
| `400` | `validation_error` | identificador inválido |
| `403` | `owner_required` | quem pediu é membro, não o dono |
| `404` | `group_not_found` | o grupo não existe ou a conta não tem acesso |
| `404` | `participant_not_found` | o participante não existe nesse grupo |
| `409` | `participant_in_use` | está em despesa ou pagamento |

```json
{
  "error": {
    "code": "participant_in_use",
    "message": "Este participante está em despesas ou pagamentos e não pode ser excluído.",
    "fields": []
  }
}
```

### POST /groups/{group_id}/expenses

Lança uma despesa no grupo e calcula a parte de cada pessoa.

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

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

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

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

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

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

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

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

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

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

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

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

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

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

- Autenticação: [sessão](#sessão); [membro ou dono](#acesso-aos-grupos)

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

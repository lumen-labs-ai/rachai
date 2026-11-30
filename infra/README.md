# Infra

Scripts de apoio ao time (DevOps). O ambiente de desenvolvimento do dia a dia está no
`docker-compose.yml` da raiz; aqui fica o que ajuda a testar PRs neste computador.

## Acesso: só este computador (padrão)

Por padrão, as três portas publicadas ficam só no loopback (`127.0.0.1`):

- Web: http://localhost:5173
- API: http://localhost:8000 (e `/health`, `/docs`)
- PostgreSQL: `localhost:5432`

Ninguém na rede local alcança essas portas. O endereço da rede é fixo no compose, e
nenhuma variável do `.env` muda isso.

Para subir só para uso local, na raiz do repositório:

```powershell
docker compose up --build
```

## Modo celular: acessar pela rede de casa

Use para abrir o Rachaí no celular, na mesma rede Wi-Fi. Ele é **desligado por padrão** e
só liga quando você pede.

> **Aviso:** com o modo celular ligado, **qualquer pessoa na mesma rede alcança a tela de
> entrar e a API**. O acesso é por **HTTP, sem criptografia**: senha e cookie de sessão
> trafegam legíveis na rede, e quem os captura entra na conta. Use só em rede de confiança,
> **só com contas e dados fictícios**, com senha que não é usada em nenhum outro lugar, e
> desligue ao terminar. O PostgreSQL continua só no computador, mesmo com o modo celular
> ligado. Veja [ADR 0008](../docs/adr/0008-autenticacao-com-sessao.md).

### Ligar pelo script (recomendado)

```powershell
powershell -ExecutionPolicy Bypass -File .\infra\testar-pr.ps1 -PR 12 -ModoCelular
```

O script detecta o IP do computador na rede (adaptador Wi-Fi ou Ethernet). Ele ignora
adaptadores virtuais (`vEthernet`, WSL) e o Tailscale. Se detectar mais de um IP, ou
nenhum, para e pede o endereço:

```powershell
powershell -ExecutionPolicy Bypass -File .\infra\testar-pr.ps1 -PR 12 -ModoCelular -IpRede 192.168.0.10
```

Ao terminar, o script mostra o endereço para abrir no celular, por exemplo
`http://192.168.0.10:5173`.

Abra também **neste computador pelo IP**, e não por `localhost`. Com a API no IP, o cookie de
sessão só vale quando a tela e a API estão no mesmo endereço: pelo `localhost`, o login não
funciona. O script mostra os endereços com o IP quando o modo celular está ligado.

### Ligar direto com o Docker Compose

Na raiz do repositório (PowerShell). Substitua o IP pelo do seu computador:

```powershell
$env:RACHAI_IP_REDE = "192.168.0.10"
docker compose -f docker-compose.yml -f docker-compose.celular.yml up --build
```

Sem `RACHAI_IP_REDE`, o compose para com a mensagem pedindo a variável. Isso é de
propósito: o modo celular não liga sozinho.

Requisito: Docker Compose v2.24 ou mais novo (o override usa a marcação `!override`).

### Desligar

```powershell
powershell -ExecutionPolicy Bypass -File .\infra\testar-pr.ps1 -Desligar
```

Ou, com o compose direto, na raiz do repositório:

```powershell
docker compose -f docker-compose.yml -f docker-compose.celular.yml down
```

Depois de desligar, a rede deixa de alcançar o Rachaí. Confira com `docker ps`: as portas
passam a aparecer só como `127.0.0.1:...`.

### Firewall do Windows

O computador só recebe conexões da rede se o firewall do Windows permitir. Neste
computador, o adaptador da rede de casa (Ethernet) está no perfil **Público**, que o
Windows costuma bloquear para entrada. Se o celular não abrir:

- Confirme que o celular está na mesma rede e que o IP usado é o do computador.
- Veja se o Windows perguntou sobre o acesso do Docker Desktop e se você permitiu.
- Para liberar, o Paulo precisaria autorizar as portas 5173 e 8000 (entrada, perfil
  Privado ou Público) no firewall do Windows. Isso é uma mudança no computador: o script
  não faz, e nós não alteramos o firewall.

O script não altera firewall nem outras configurações do Windows.

## Testar um PR localmente (Windows)

O script `testar-pr.ps1` pega um ou mais PRs do GitHub, junta todos à `main`, sobe o
Rachaí com Docker Compose em segundo plano e mostra os links.

Requisitos: Windows 11, Docker Desktop aberto e pronto, Git.

### Subir

Na pasta do repositório:

```powershell
powershell -ExecutionPolicy Bypass -File .\infra\testar-pr.ps1 -PR 12
powershell -ExecutionPolicy Bypass -File .\infra\testar-pr.ps1 -PR 12,15
```

Vários PRs: separe por vírgula (`-PR 12,15`) ou coloque os números entre aspas, separados por
espaço (`-PR "12 15"`). Sem aspas, `-PR 12 15` não funciona no PowerShell (erro
`PositionalParameterNotFound`), porque o espaço separa os argumentos. Número inválido (texto,
zero ou negativo) é recusado antes de qualquer coisa ser feita.

Sem `-ModoCelular`, as portas ficam só no loopback. Com `-ModoCelular`, veja a seção acima.

A primeira vez pode demorar alguns minutos, por causa do build das imagens.

### Desligar

```powershell
powershell -ExecutionPolicy Bypass -File .\infra\testar-pr.ps1 -Desligar
```

Isso para os containers e mantém os dados (volumes). Para apagar também os dados de
teste:

```powershell
powershell -ExecutionPolicy Bypass -File .\infra\testar-pr.ps1 -Desligar -ApagarVolumes
```

`-ApagarVolumes` apaga só os volumes do projeto de teste (`rachai-testar-pr`).

### Onde ele trabalha

- Pasta própria: `%LOCALAPPDATA%\rachai-testar-pr`. Use `-Dir <caminho>` para outra pasta.
  Ele não usa o seu clone de desenvolvimento nem os seus dados.
- Marcador: ao clonar, o script cria `.git\rachai-testar-pr`. Só usa uma pasta que tenha
  esse marcador (também para `-Desligar`). Pasta existente, não vazia e sem marcador é
  recusada antes de qualquer comando git ou docker: o script não mexe nela.
- Pasta de teste criada antes desse marcador existir: apague-a à mão uma vez
  (`Remove-Item -Recurse -Force "$env:LOCALAPPDATA\rachai-testar-pr"`) e rode de novo.
- Projeto Compose próprio: `rachai-testar-pr` na pasta padrão. Com outra pasta (`-Dir`), o
  projeto ganha um sufixo da pasta (`rachai-testar-pr-<sufixo>`), então `-Desligar -Dir ...`
  nunca para a stack de outra pasta. Não mexe em outras stacks.
- Os PRs são juntados à `main` com `git merge --no-ff`, só na pasta de teste.

### O que ele recusa (e por quê)

- **Docker parado**: pede para abrir o Docker Desktop.
- **Porta ocupada** (5173, 8000 ou 5432): outra coisa está rodando, por exemplo a sua
  própria stack. Desligue essa stack e rode de novo.
- **Conflito de merge** entre a `main` e o PR: o script aborta, lista os arquivos e não
  continua.
- **PR de fork**: recusado por padrão. O script executa o código do PR neste computador,
  então só roda PRs da própria branch do repositório. Para rodar mesmo assim, use
  `-PermitirFork`, sabendo disso.
- **Pasta sem o marcador** (por exemplo, o seu clone de desenvolvimento apontado com
  `-Dir`): recusada antes de qualquer comando git, inclusive com `-Desligar`.
- **Pasta de teste com alterações não commitadas** ou com outro remoto: não mexe nela.
- **IP da rede não detectado ou ambíguo** com `-ModoCelular`: pede `-IpRede`.
- **Falha no `docker compose up`**: o script para e avisa que parte da stack pode ter
  subido. Use `-Desligar` para derrubar tudo.

Se algum passo falhar, o script para na hora. Não roda os comandos seguintes.

### Segredos

O login não pede segredo novo: a sessão é um token aleatório guardado no banco (só o hash),
sem chave de assinatura. A senha fica só como hash Argon2id. Por isso `SESSION_COOKIE_SECURE`
é a única variável de sessão: `false` no compose (padrão local e modo celular, ambos em HTTP) e
`true` só quando houver HTTPS.

O script não tem segredos. Se a variável de ambiente `GITHUB_TOKEN` estiver definida,
ele a usa só para consultar a API do GitHub (evita o limite de requisições sem login).
Não é obrigatória, porque o repositório é público. O IP da rede não vai para o
repositório: ele é detectado ou informado na hora.

## Backup e restauração do banco

Os backups têm dados pessoais: ficam **fora do repositório**. O `.gitignore` também bloqueia
`backups/` e `*.dump`, mas a proteção principal é a pasta escolhida.

Requisitos: Windows 11, Docker Desktop aberto, e o serviço `db` ligado
(`docker compose up -d db`). Rode na raiz do repositório.

### Fazer um backup

```powershell
powershell -ExecutionPolicy Bypass -File .\infra\backup-banco.ps1
```

- Gera um arquivo `rachai-AAAAMMDD-HHMMSS.dump` em `%USERPROFILE%\rachai-backups` (padrão).
  Para outra pasta: `-Dir <caminho>`.
- Não altera o banco. Antes de salvar, restaura o backup inteiro num banco temporário de
  verificação e apaga esse banco. A conferência só do índice (`pg_restore --list`) não basta:
  ela não lê os dados, e um arquivo com dano no fim pode passar por ela. Se a restauração de
  teste falhar, nada é salvo.
- Nunca sobrescreve arquivo existente. Se a pasta estiver dentro do repositório, recusa.
- Se o `db` estiver parado, recusa e diz como subir.

### Restaurar

```powershell
powershell -ExecutionPolicy Bypass -File .\infra\restaurar-banco.ps1 -Arquivo <arquivo.dump>
```

- Por padrão, restaura em um banco **novo** (`rachai_restaurado_<data>`). Não apaga nada.
- Para outro nome: `-BancoDestino <nome>` (letras minúsculas, números e `_`).
- Se o banco de destino já existir, recusa. Só com `-SobrescreverBanco` ele é apagado e
  recriado. Essa ação é **irreversível**; o script avisa quando o destino é o banco principal.
- A restauração roda primeiro em um banco temporário (`rachai_restauracao_tmp_<data>`). Só
  se ela der certo, o temporário recebe o nome de destino. Um arquivo corrompido, ou uma
  falha no meio, apaga o temporário e não toca no destino, mesmo com `-SobrescreverBanco`.
- Com `-SobrescreverBanco`, o banco antigo só sai depois da restauração dar certo.
- Para a API usar o banco restaurado, troque `POSTGRES_DB` no `.env` e recrie o serviço.

Para o projeto Compose de outra pasta ou de teste, defina `COMPOSE_PROJECT_NAME` antes de
rodar. Os scripts sempre usam o container `db` daquele projeto.

### O que não é coberto

- Backup agendado: é manual. Um agendamento seria outro passo, com aprovação.
- Cópia para fora do computador (nuvem, outro disco): não é feita pelo script.
- Arquivos de upload (se houver): os scripts cobrem só o PostgreSQL.

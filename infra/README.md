# Infra

Scripts de apoio ao time (DevOps). O ambiente de desenvolvimento do dia a dia está no
`docker-compose.yml` da raiz; aqui fica o que ajuda a testar PRs neste computador.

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

Ao terminar, o script mostra:

- Web: http://localhost:5173
- API: http://localhost:8000/health (e http://localhost:8000/docs)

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
- Projeto Compose próprio: `rachai-testar-pr`. Não mexe em outras stacks.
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
- **Falha no `docker compose up`**: o script para e avisa que parte da stack pode ter
  subido. Use `-Desligar` para derrubar tudo.

Se algum passo falhar, o script para na hora. Não roda os comandos seguintes.

### Segredos

O script não tem segredos. Se a variável de ambiente `GITHUB_TOKEN` estiver definida,
ele a usa só para consultar a API do GitHub (evita o limite de requisições sem login).
Não é obrigatória, porque o repositório é público.

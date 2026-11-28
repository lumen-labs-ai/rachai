#Requires -Version 5.1
<#
.SYNOPSIS
    Sobe o Rachaí com um ou mais PRs juntados à main, para testar neste computador.

.DESCRIPTION
    Usa uma pasta e um projeto Compose próprios (rachai-testar-pr), separados do seu
    clone de desenvolvimento e dos seus dados. Veja infra/README.md.

.EXAMPLE
    .\infra\testar-pr.ps1 -PR 12

.EXAMPLE
    .\infra\testar-pr.ps1 -PR 12,15

.EXAMPLE
    .\infra\testar-pr.ps1 -Desligar

.EXAMPLE
    .\infra\testar-pr.ps1 -Desligar -ApagarVolumes
#>
[CmdletBinding(DefaultParameterSetName = 'Subir')]
param(
    [Parameter(ParameterSetName = 'Subir', Mandatory = $true)]
    [int[]]$PR,

    [Parameter(ParameterSetName = 'Desligar', Mandatory = $true)]
    [switch]$Desligar,

    [Parameter(ParameterSetName = 'Desligar')]
    [switch]$ApagarVolumes,

    [Parameter(ParameterSetName = 'Subir')]
    [switch]$PermitirFork,

    [string]$Dir = (Join-Path $env:LOCALAPPDATA 'rachai-testar-pr')
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo        = 'lumen-labs-ai/rachai'
$RepoUrl     = "https://github.com/$Repo.git"
$Project     = 'rachai-testar-pr'
$Compose     = Join-Path $Dir 'docker-compose.yml'
# Marcador que o script cria dentro de .git ao clonar. Sem ele, a pasta não é dele.
$Marcador    = Join-Path $Dir '.git\rachai-testar-pr'
$Portas      = @(5173, 8000, 5432)   # web, api, db
$MergeNome   = 'rachai-testar-pr'
$MergeEmail  = 'testar-pr@localhost'

# ---------- utilitários ----------

function Write-Step([string]$Texto) {
    Write-Host "==> $Texto" -ForegroundColor Cyan
}

function Stop-Teste([string]$Mensagem) {
    Write-Host ''
    Write-Host "ERRO: $Mensagem" -ForegroundColor Red
    exit 1
}

# Roda um programa e devolve código e saída. Não deixa o stderr do programa virar exceção.
function Invoke-Capturando {
    param([string]$Programa, [string[]]$Argumentos)
    $anterior = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $saida = @(& $Programa @Argumentos 2>&1 | ForEach-Object { $_.ToString() })
        $codigo = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $anterior
    }
    return [pscustomobject]@{ Codigo = $codigo; Saida = $saida }
}

# Como Invoke-Capturando, mas para se o programa falhar, com as últimas linhas da saída.
function Invoke-Checado {
    param([string]$Programa, [string[]]$Argumentos, [string]$Falha)
    $r = Invoke-Capturando $Programa $Argumentos
    if ($r.Codigo -ne 0) {
        $ultimas = ($r.Saida | Select-Object -Last 12) -join "`n"
        Stop-Teste "$Falha`n$ultimas"
    }
    return $r.Saida
}

# Para comandos longos (clone, build): mostra a saída na hora e para se falhar.
function Invoke-AoVivo {
    param([string]$Programa, [string[]]$Argumentos, [string]$Falha)
    $anterior = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $Programa @Argumentos 2>&1 | ForEach-Object { Write-Host $_.ToString() }
        $codigo = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $anterior
    }
    if ($codigo -ne 0) {
        Stop-Teste "$Falha (código $codigo)."
    }
}

function Test-Git {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        Stop-Teste 'git não encontrado. Instale o Git for Windows e rode de novo.'
    }
}

function Test-Docker {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Stop-Teste 'Docker não encontrado. Instale o Docker Desktop.'
    }
    $info = Invoke-Capturando 'docker' @('info', '--format', '{{.ServerVersion}}')
    if ($info.Codigo -ne 0) {
        Stop-Teste 'O Docker não está rodando. Abra o Docker Desktop, espere ele ficar pronto e rode de novo.'
    }
    $compose = Invoke-Capturando 'docker' @('compose', 'version')
    if ($compose.Codigo -ne 0) {
        Stop-Teste 'Docker Compose não disponível (docker compose version falhou). Atualize o Docker Desktop.'
    }
}

function Test-PortaLivre([int]$Porta) {
    $listener = $null
    try {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Any, $Porta)
        $listener.Start()
        return $true
    }
    catch {
        return $false
    }
    finally {
        if ($listener) { $listener.Stop() }
    }
}

function Test-ProjetoRodando {
    $r = Invoke-Capturando 'docker' @('ps', '-q', '--filter', "label=com.docker.compose.project=$Project")
    return ($r.Codigo -eq 0 -and @($r.Saida | Where-Object { $_ -match '\S' }).Count -gt 0)
}

function Wait-Url([string]$Url, [int]$SegundosLimite) {
    $fim = (Get-Date).AddSeconds($SegundosLimite)
    while ((Get-Date) -lt $fim) {
        try {
            $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 5
            if ($resp.StatusCode -eq 200) { return $true }
        }
        catch {
            # ainda subindo; tenta de novo
        }
        Start-Sleep -Seconds 3
    }
    return $false
}

function Show-Logs {
    $logs = Invoke-Capturando 'docker' @('compose', '-p', $Project, '-f', $Compose, '--project-directory', $Dir, 'logs', '--tail', '40')
    Write-Host ''
    Write-Host 'Últimas linhas dos logs:' -ForegroundColor Yellow
    $logs.Saida | ForEach-Object { Write-Host $_ }
}

# ---------- pasta de teste ----------

# Roda antes de qualquer comando git ou docker compose. Se a pasta existe, não está vazia e
# não tem o marcador, para aqui: o script nunca mexe em pasta que não criou.
function Assert-PastaDeTeste {
    if (-not (Test-Path $Dir)) { return }
    $vazia = (@(Get-ChildItem -Force $Dir).Count -eq 0)
    if ($vazia -or (Test-Path $Marcador)) { return }
    Stop-Teste ("A pasta $Dir existe e não foi criada por este script (falta o marcador .git\rachai-testar-pr). " +
        "Por segurança, nada foi feito nela. Se for a pasta de teste antiga, apague-a à mão uma vez " +
        "(Remove-Item -Recurse -Force '$Dir') e rode de novo. Se for outra pasta, como o seu clone de " +
        "desenvolvimento, escolha outra com -Dir.")
}

function Initialize-Clone {
    if (Test-Path $Marcador) {
        $origem = [string](Invoke-Checado 'git' @('-C', $Dir, 'remote', 'get-url', 'origin') 'Não consegui ler o remoto da pasta de teste.' | Select-Object -First 1)
        if ($origem.Trim() -ne $RepoUrl) {
            Stop-Teste "A pasta $Dir é um repositório com outro remoto ($origem). Escolha outra pasta com -Dir."
        }
        $sujo = Invoke-Checado 'git' @('-C', $Dir, 'status', '--porcelain') 'git status falhou.'
        if (@($sujo | Where-Object { $_ -match '\S' }).Count -gt 0) {
            Stop-Teste "A pasta $Dir tem alterações não commitadas. Ela é só para o teste: escolha outra com -Dir ou apague a pasta."
        }
        Write-Step "Atualizando a pasta de teste ($Dir)"
        Invoke-AoVivo 'git' @('-C', $Dir, 'fetch', 'origin', '--prune') 'git fetch falhou (sem internet?).'
    }
    else {
        Write-Step "Clonando o repositório em $Dir"
        Invoke-AoVivo 'git' @('clone', $RepoUrl, $Dir) 'git clone falhou (sem internet?).'
        Set-Content -Path $Marcador -Value 'Criado por infra/testar-pr.ps1. Só este script usa esta pasta.' -Encoding ASCII
    }
}

# ---------- PRs ----------

function Get-PRInfo([int]$Numero) {
    $cabecalhos = @{ Accept = 'application/vnd.github+json' }
    if ($env:GITHUB_TOKEN) {
        $cabecalhos['Authorization'] = "Bearer $env:GITHUB_TOKEN"
    }
    try {
        return Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/pulls/$Numero" -Headers $cabecalhos -UserAgent 'rachai-testar-pr' -UseBasicParsing
    }
    catch {
        $codigo = $null
        if ($_.Exception.Response) { $codigo = [int]$_.Exception.Response.StatusCode }
        if ($codigo -eq 404) { Stop-Teste "O PR #$Numero não existe em $Repo." }
        Stop-Teste "Não consegui consultar o PR #$Numero na API do GitHub ($($_.Exception.Message)). Sem internet ou limite de requisições?"
    }
}

function Merge-PR([int]$Numero) {
    $r = Invoke-Capturando 'git' @('-C', $Dir, '-c', "user.name=$MergeNome", '-c', "user.email=$MergeEmail", 'merge', '--no-ff', '--no-edit', "refs/rachai-testar/pr-$Numero")
    if ($r.Codigo -eq 0) { return }

    $conflitos = Invoke-Capturando 'git' @('-C', $Dir, 'diff', '--name-only', '--diff-filter=U')
    Invoke-Capturando 'git' @('-C', $Dir, 'merge', '--abort') | Out-Null
    $arquivos = @($conflitos.Saida | Where-Object { $_ -match '\S' })
    if ($arquivos.Count -eq 0) {
        Stop-Teste "git merge do PR #$Numero falhou:`n$(($r.Saida | Select-Object -Last 8) -join "`n")"
    }
    $lista = ($arquivos | ForEach-Object { "  - $_" }) -join "`n"
    Stop-Teste "Conflito de merge entre a main e o PR #$Numero. Arquivos em conflito:`n$lista`nPeça para o autor atualizar a branch com a main e rode de novo."
}

# ---------- ações ----------

function Start-Teste {
    Test-Git
    Test-Docker

    $numeros = @($PR | Select-Object -Unique)
    foreach ($n in $numeros) {
        if ($n -le 0) { Stop-Teste "Número de PR inválido: $n." }
    }

    Assert-PastaDeTeste

    # Confere todos os PRs antes de baixar ou subir qualquer coisa.
    $infos = @()
    foreach ($n in $numeros) {
        $info = Get-PRInfo $n
        if (-not $info.head.repo) {
            Stop-Teste "O PR #$n não tem branch disponível (a branch foi apagada?)."
        }
        $ehFork = ($info.head.repo.full_name -ne $Repo)
        if ($ehFork -and -not $PermitirFork) {
            Stop-Teste "O PR #$n vem de um fork ($($info.head.repo.full_name)). O script executa o código do PR neste computador, então só roda PRs da própria branch do repositório. Para rodar mesmo assim, use -PermitirFork."
        }
        if ($ehFork) {
            Write-Host "Aviso: o PR #$n vem de um fork e você escolheu -PermitirFork." -ForegroundColor Yellow
        }
        if ($info.state -ne 'open') {
            Write-Host "Aviso: o PR #$n está $($info.state)." -ForegroundColor Yellow
        }
        $infos += $info
    }

    if (-not (Test-ProjetoRodando)) {
        $ocupadas = @($Portas | Where-Object { -not (Test-PortaLivre $_) })
        if ($ocupadas.Count -gt 0) {
            Stop-Teste "Porta(s) em uso: $($ocupadas -join ', '). Outra coisa está usando essas portas, por exemplo outro docker compose do Rachaí. Desligue essa outra stack e rode de novo."
        }
    }

    Initialize-Clone

    Write-Step 'Indo para a main atualizada'
    Invoke-Checado 'git' @('-C', $Dir, 'checkout', '-q', '-B', 'rachai-testar', 'origin/main') 'Não consegui ir para a main atualizada.' | Out-Null

    foreach ($info in $infos) {
        $n = [int]$info.number
        Write-Step "Juntando o PR #$n à main: $($info.title)"
        Invoke-AoVivo 'git' @('-C', $Dir, 'fetch', 'origin', "+refs/pull/$n/head:refs/rachai-testar/pr-$n") "Não consegui baixar o PR #$n."
        Merge-PR $n
    }

    Write-Step 'Subindo o Rachaí (a primeira vez pode demorar alguns minutos)'
    Invoke-AoVivo 'docker' @('compose', '-p', $Project, '-f', $Compose, '--project-directory', $Dir, 'up', '--build', '-d') 'docker compose up falhou. Parte da stack pode ter subido: veja a mensagem acima e use -Desligar para derrubar tudo.'

    Write-Step 'Esperando a API e o web responderem'
    if (-not (Wait-Url 'http://localhost:8000/health' 180)) {
        Show-Logs
        Stop-Teste "A API não respondeu em http://localhost:8000/health em 3 minutos. A stack ficou no ar para você ver; para desligar: .\infra\testar-pr.ps1 -Desligar"
    }
    if (-not (Wait-Url 'http://localhost:5173/' 120)) {
        Show-Logs
        Stop-Teste "O web não respondeu em http://localhost:5173 em 2 minutos. A stack ficou no ar para você ver; para desligar: .\infra\testar-pr.ps1 -Desligar"
    }

    Write-Host ''
    Write-Host 'Pronto. Abra no navegador:' -ForegroundColor Green
    Write-Host '  Web:          http://localhost:5173'
    Write-Host '  API /health:  http://localhost:8000/health'
    Write-Host '  API docs:     http://localhost:8000/docs'
    Write-Host ''
    Write-Host 'PRs juntados à main:'
    foreach ($info in $infos) {
        Write-Host "  #$($info.number) $($info.title)  ($($info.html_url))"
    }
    Write-Host ''
    Write-Host 'Para desligar: .\infra\testar-pr.ps1 -Desligar'
}

function Stop-Stack {
    Assert-PastaDeTeste
    Test-Docker

    $comando = @('compose', '-p', $Project)
    if (Test-Path $Compose) {
        $comando += @('-f', $Compose, '--project-directory', $Dir)
    }
    $comando += 'down'
    if ($ApagarVolumes) {
        $comando += '-v'
        Write-Host "Atenção: os volumes do projeto $Project (só os de teste) serão apagados." -ForegroundColor Yellow
    }
    else {
        Write-Host 'Os dados (volumes) são mantidos. Use -ApagarVolumes para apagá-los.'
    }

    Write-Step 'Desligando o Rachaí de teste'
    Invoke-AoVivo 'docker' $comando 'docker compose down falhou.'
    Write-Host 'Tudo desligado.' -ForegroundColor Green
}

# ---------- entrada ----------

if ($Desligar) {
    Stop-Stack
    exit 0
}

Start-Teste
exit 0

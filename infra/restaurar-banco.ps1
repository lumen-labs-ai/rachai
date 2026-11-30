<#
.SYNOPSIS
    Restaura um backup do PostgreSQL do Rachaí (arquivo .dump gerado por backup-banco.ps1).

.DESCRIPTION
    Por padrão, restaura em um banco NOVO com nome próprio. Não apaga nada.
    O arquivo é conferido antes de qualquer alteração. Se o banco de destino já existir,
    o script recusa, a menos que você use -SobrescreverBanco. Só então ele apaga o banco de
    destino e o recria (ação irreversível). Os outros bancos do container não são tocados.

    Rode na raiz do repositório, com o serviço db ligado (docker compose up -d db).
    Para outro projeto Compose, defina COMPOSE_PROJECT_NAME antes de rodar.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\infra\restaurar-banco.ps1 -Arquivo C:\Users\Paulo\rachai-backups\rachai-20261130-101500.dump

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\infra\restaurar-banco.ps1 -Arquivo <arquivo> -BancoDestino rachai_teste -SobrescreverBanco
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Arquivo,

    # Nome do banco que recebe a restauração. Só letras minúsculas, números e _ (até 63).
    [string]$BancoDestino = ('rachai_restaurado_' + (Get-Date -Format 'yyyyMMddHHmmss')),

    # Permite apagar e recriar o banco de destino, se ele já existir. Ação irreversível.
    [switch]$SobrescreverBanco
)

$ErrorActionPreference = 'Continue'
$ArquivoTemporario = '/tmp/rachai-restore.dump'

function Stop-Restauracao([string]$Mensagem) {
    Write-Host ''
    Write-Host "ERRO: $Mensagem" -ForegroundColor Red
    exit 1
}

function Write-Passo([string]$Texto) {
    Write-Host "==> $Texto" -ForegroundColor Cyan
}

# Roda o psql direto no container, sem shell: o SQL não passa por aspas de sh.
# Os nomes de banco são validados antes, então entram no SQL sem risco.
function Invoke-Psql([string]$Banco, [string]$Sql) {
    # Out-Host: a saída do psql vai para a tela, e a função devolve só o código de saída.
    docker compose exec -T db psql -v ON_ERROR_STOP=1 -U $Usuario -d $Banco -tA -c $Sql | Out-Host
    return $LASTEXITCODE
}

# 1. Entradas
if (-not (Test-Path -LiteralPath $Arquivo -PathType Leaf)) {
    Stop-Restauracao "Arquivo não encontrado: $Arquivo"
}
$ArquivoCompleto = (Resolve-Path -LiteralPath $Arquivo).Path
if ([IO.Path]::GetExtension($ArquivoCompleto) -ne '.dump') {
    Stop-Restauracao 'O arquivo precisa ser um .dump gerado por infra\backup-banco.ps1.'
}
if ($BancoDestino -notmatch '^[a-z][a-z0-9_]{0,62}$') {
    Stop-Restauracao "Nome de banco inválido: $BancoDestino. Use letras minúsculas, números e _, começando por letra."
}
if ($BancoDestino -in @('postgres', 'template0', 'template1')) {
    Stop-Restauracao "$BancoDestino é um banco do próprio PostgreSQL. Escolha outro nome."
}

# 2. Pré-requisitos
Write-Passo 'Conferindo o Docker e o serviço db'
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Stop-Restauracao 'O Docker não está rodando. Abra o Docker Desktop e tente de novo.'
}
$idDb = (docker compose ps --status running -q db) | Select-Object -First 1
if (-not $idDb) {
    Stop-Restauracao 'O serviço db não está rodando. Suba com: docker compose up -d db'
}
$Usuario = (docker compose exec -T db printenv POSTGRES_USER | Out-String).Trim()
$BancoPrincipal = (docker compose exec -T db printenv POSTGRES_DB | Out-String).Trim()
if (-not $Usuario -or -not $BancoPrincipal) {
    Stop-Restauracao 'Não consegui ler POSTGRES_USER e POSTGRES_DB do container db.'
}

# 3. Confere o arquivo antes de qualquer alteração no banco
Write-Passo 'Copiando o backup para o container e conferindo a leitura'
docker compose cp $ArquivoCompleto "db:$ArquivoTemporario"
if ($LASTEXITCODE -ne 0) {
    Stop-Restauracao 'Não consegui copiar o arquivo para o container. Nada foi alterado.'
}
docker compose exec -T db sh -c "pg_restore --list $ArquivoTemporario > /dev/null"
if ($LASTEXITCODE -ne 0) {
    docker compose exec -T db rm -f $ArquivoTemporario | Out-Null
    Stop-Restauracao 'O arquivo não passou na conferência do pg_restore --list (talvez corrompido). Nada foi alterado.'
}

# 4. Destino: já existe?
$saida = docker compose exec -T db psql -v ON_ERROR_STOP=1 -U $Usuario -d postgres -tA -c "SELECT count(*) FROM pg_database WHERE datname = '$BancoDestino'"
if ($LASTEXITCODE -ne 0 -or (($saida | Out-String).Trim()) -notmatch '^[01]$') {
    docker compose exec -T db rm -f $ArquivoTemporario | Out-Null
    Stop-Restauracao 'Não consegui consultar os bancos no PostgreSQL. Nada foi alterado.'
}
$bancoExiste = (($saida | Out-String).Trim() -eq '1')

if ($bancoExiste) {
    if (-not $SobrescreverBanco) {
        docker compose exec -T db rm -f $ArquivoTemporario | Out-Null
        Stop-Restauracao "O banco $BancoDestino já existe. Nada foi alterado. Escolha outro nome com -BancoDestino, ou use -SobrescreverBanco para apagar e recriar esse banco (ação irreversível)."
    }
    if ($BancoDestino -eq $BancoPrincipal) {
        Write-Host "Atenção: $BancoDestino é o banco principal do Rachaí. Os dados atuais dele serão apagados." -ForegroundColor Yellow
    }
    Write-Passo "Apagando o banco $BancoDestino (a pedido de -SobrescreverBanco)"
    if ((Invoke-Psql 'postgres' "DROP DATABASE $BancoDestino WITH (FORCE)") -ne 0) {
        docker compose exec -T db rm -f $ArquivoTemporario | Out-Null
        Stop-Restauracao "Não consegui apagar $BancoDestino. Nada novo foi criado."
    }
}

# 5. Cria o banco e restaura
Write-Passo "Criando o banco $BancoDestino"
if ((Invoke-Psql 'postgres' "CREATE DATABASE $BancoDestino") -ne 0) {
    docker compose exec -T db rm -f $ArquivoTemporario | Out-Null
    Stop-Restauracao "Não consegui criar o banco $BancoDestino."
}

Write-Passo "Restaurando em $BancoDestino"
docker compose exec -T db sh -c "pg_restore --no-owner --no-privileges -U $Usuario -d $BancoDestino $ArquivoTemporario > /dev/null"
$restaurou = ($LASTEXITCODE -eq 0)
docker compose exec -T db rm -f $ArquivoTemporario | Out-Null
if (-not $restaurou) {
    Stop-Restauracao "O pg_restore falhou em $BancoDestino. O banco pode ter ficado parcial; veja a mensagem acima. Para refazer: rode de novo com -SobrescreverBanco."
}

# 6. Confere as tabelas do banco restaurado
$tabelas = docker compose exec -T db psql -v ON_ERROR_STOP=1 -U $Usuario -d $BancoDestino -tA -c "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'"
Write-Host ''
Write-Host "Restaurado em ${BancoDestino}: $(($tabelas | Out-String).Trim()) tabela(s) no schema public." -ForegroundColor Green
Write-Host "O banco principal ($BancoPrincipal) não foi alterado, a menos que ele tenha sido o destino com -SobrescreverBanco."
Write-Host 'Para a API usar esse banco, troque POSTGRES_DB no .env e recrie o serviço.'

<#
.SYNOPSIS
    Faz uma cópia de segurança do PostgreSQL do Rachaí (formato do pg_dump, -Fc).

.DESCRIPTION
    Roda pg_dump dentro do container db, copia o arquivo para a pasta de backups e confere se
    ele pode ser lido (pg_restore --list). Não altera o banco. Nunca sobrescreve um arquivo
    que já existe. A pasta padrão fica fora do repositório.

    Rode na raiz do repositório, com o serviço db ligado (docker compose up -d db).
    Para outro projeto Compose, defina COMPOSE_PROJECT_NAME antes de rodar.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\infra\backup-banco.ps1

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\infra\backup-banco.ps1 -Dir D:\rachai-backups
#>
[CmdletBinding()]
param(
    # Pasta de destino. Padrão: uma pasta do seu usuário, fora do repositório.
    [string]$Dir = (Join-Path $env:USERPROFILE 'rachai-backups')
)

# O docker escreve avisos no stderr; o código de saída é que decide, então não paramos nele.
$ErrorActionPreference = 'Continue'
$Raiz = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..')).TrimEnd('\')
$ArquivoTemporario = '/tmp/rachai-backup.dump'

function Stop-Backup([string]$Mensagem) {
    Write-Host ''
    Write-Host "ERRO: $Mensagem" -ForegroundColor Red
    exit 1
}

function Write-Passo([string]$Texto) {
    Write-Host "==> $Texto" -ForegroundColor Cyan
}

# psql direto no container (sem shell). A saída vai para a tela; a função devolve o código.
function Invoke-Psql([string]$Banco, [string]$Sql) {
    docker compose exec -T db psql -v ON_ERROR_STOP=1 -U $Usuario -d $Banco -tA -c $Sql | Out-Host
    return $LASTEXITCODE
}

# 1. Pré-requisitos
Write-Passo 'Conferindo o Docker e o serviço db'
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Stop-Backup 'O Docker não está rodando. Abra o Docker Desktop e tente de novo.'
}

$idDb = (docker compose ps --status running -q db) | Select-Object -First 1
if (-not $idDb) {
    Stop-Backup 'O serviço db não está rodando. Suba com: docker compose up -d db'
}
$Usuario = (docker compose exec -T db printenv POSTGRES_USER | Out-String).Trim()
if (-not $Usuario) {
    Stop-Backup 'Não consegui ler POSTGRES_USER do container db.'
}

# 2. Destino fora do repositório
$DirCompleto = [IO.Path]::GetFullPath($Dir).TrimEnd('\')
if ($DirCompleto -eq $Raiz -or $DirCompleto.StartsWith("$Raiz\", [StringComparison]::OrdinalIgnoreCase)) {
    Stop-Backup "A pasta de backup está dentro do repositório ($DirCompleto). Backups têm dados pessoais e não podem ir para o git: escolha outra pasta com -Dir."
}
New-Item -ItemType Directory -Force -Path $DirCompleto | Out-Null

$Nome = 'rachai-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.dump'
$Destino = Join-Path $DirCompleto $Nome
if (Test-Path -LiteralPath $Destino) {
    Stop-Backup "O arquivo $Destino já existe. Espere um segundo e rode de novo."
}

# 3. Dump dentro do container (variáveis de ambiente do próprio container)
Write-Passo 'Gerando o backup dentro do container db'
docker compose exec -T db sh -c "pg_dump -Fc -U `$POSTGRES_USER -d `$POSTGRES_DB -f $ArquivoTemporario"
if ($LASTEXITCODE -ne 0) {
    Stop-Backup 'O pg_dump falhou. O banco não foi alterado. Veja a mensagem acima.'
}

# 4. Confere o backup restaurando-o de verdade num banco temporário (não só o índice).
#    Se falhar, o arquivo não é salvo. O banco temporário é apagado em qualquer caso.
$Verificacao = 'rachai_verificacao_backup_' + (Get-Date -Format 'yyyyMMddHHmmss')
Write-Passo "Conferindo o backup com uma restauração de teste ($Verificacao)"
if ((Invoke-Psql 'postgres' "CREATE DATABASE $Verificacao") -ne 0) {
    docker compose exec -T db rm -f $ArquivoTemporario | Out-Null
    Stop-Backup 'Não consegui criar o banco de verificação. Nada foi salvo.'
}
docker compose exec -T db sh -c "pg_restore --no-owner --no-privileges -U $Usuario -d $Verificacao $ArquivoTemporario > /dev/null"
$leu = ($LASTEXITCODE -eq 0)
Invoke-Psql 'postgres' "DROP DATABASE $Verificacao WITH (FORCE)" | Out-Null
if (-not $leu) {
    docker compose exec -T db rm -f $ArquivoTemporario | Out-Null
    Stop-Backup 'A restauração de teste falhou: o backup gerado está incompleto ou corrompido. Nada foi salvo.'
}

# 5. Copia para o computador e confere o tamanho
Write-Passo "Copiando para $Destino"
docker compose cp "db:$ArquivoTemporario" $Destino
$copiou = ($LASTEXITCODE -eq 0)
docker compose exec -T db rm -f $ArquivoTemporario | Out-Null
if (-not $copiou) {
    if (Test-Path -LiteralPath $Destino) { Remove-Item -LiteralPath $Destino -Force }
    Stop-Backup 'Não consegui copiar o backup para o computador. Nada foi salvo.'
}

$tamanho = (Get-Item -LiteralPath $Destino).Length
if ($tamanho -le 0) {
    Remove-Item -LiteralPath $Destino -Force
    Stop-Backup 'O arquivo copiado está vazio. Ele foi apagado.'
}

Write-Host ''
Write-Host "Backup pronto: $Destino ($([math]::Round($tamanho / 1KB, 1)) KB)" -ForegroundColor Green
Write-Host 'Contém dados do banco, inclusive pessoais. Guarde fora do git e em local seguro.' -ForegroundColor Yellow
Write-Host 'Para restaurar em outro banco: .\infra\restaurar-banco.ps1 -Arquivo <caminho>'

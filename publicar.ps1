# Publica os dashboards no Railway.
#
# Este repositorio e publico e NAO contem os dashboards com dados. Eles moram
# na pasta de trabalho do OneDrive e sao enviados direto para o Railway a partir
# de uma pasta de staging separada, que nao e um repositorio git -- assim nao ha
# risco de o .gitignore excluir justamente os arquivos que precisam subir.
#
# Uso:  .\publicar.ps1

$ErrorActionPreference = 'Stop'

$repo    = $PSScriptRoot
$staging = Join-Path (Split-Path $repo -Parent) 'dashboards-deploy'
$trabalho = Join-Path $env:USERPROFILE 'OneDrive\STAFF FORCE\CLAUDE PROGRAMAÇÃO\PROJETO FINANCEIRO\DASHBOARD RECEITA'

$dashboards = @('dashboard-receita.html', 'dashboard-faturamento.html')

Write-Host "Repositorio : $repo"
Write-Host "Staging     : $staging"
Write-Host "Trabalho    : $trabalho"
Write-Host ''

# 1. staging limpo
if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
New-Item -ItemType Directory -Path (Join-Path $staging 'public') -Force | Out-Null

# 2. codigo do repositorio
Copy-Item (Join-Path $repo 'server.js')            $staging
Copy-Item (Join-Path $repo 'package.json')         $staging
Copy-Item (Join-Path $repo 'public\index.html')    (Join-Path $staging 'public')

# 3. dashboards com dados, vindos da pasta de trabalho
foreach ($d in $dashboards) {
    $origem = Join-Path $trabalho $d
    if (-not (Test-Path $origem)) {
        throw "Nao encontrei $origem. Rode os scripts atualizar-*.py antes de publicar."
    }
    Copy-Item $origem (Join-Path $staging 'public')
    $tam = [math]::Round((Get-Item $origem).Length / 1KB)
    Write-Host "  + $d ($tam KB)"
}

# 4. deploy
# O projeto/servico sao informados explicitamente: a pasta de staging e
# recriada a cada execucao, entao o vinculo que o Railway guarda por caminho
# se perde e ele nao consegue adivinhar o destino sozinho.
$projeto = '277cc769-90a4-4a21-a850-48ca0f8172ea'
$servico = 'dashboards-staff-force'

Write-Host ''
Write-Host 'Enviando para o Railway...'
Push-Location $staging
try {
    railway up --detach --service $servico
    if ($LASTEXITCODE -ne 0) {
        Write-Host ''
        Write-Host 'Falhou. Se o erro foi de vinculo, refaca com:' -ForegroundColor Yellow
        Write-Host "  cd $staging"
        Write-Host "  railway link --project $projeto --service $servico"
        throw "railway up terminou com codigo $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

Write-Host ''
Write-Host 'Pronto. Acompanhe o build com:  railway logs'

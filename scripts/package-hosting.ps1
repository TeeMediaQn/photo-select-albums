param(
    [string]$Root = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stage = Join-Path $env:TEMP 'teemedia-hosting-stage'
$outZip = Join-Path (Join-Path $Root 'dist') 'TEEMEDIA-PHP-Hosting.zip'

if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory -Path $stage -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $Root 'dist') -Force | Out-Null

$copyItems = @(
    '.htaccess',
    '404.html',
    'index.html',
    'portfolio.html',
    'albums.html',
    'login.html',
    'admin.html',
    'admin-users.html',
    'admin-permissions.html',
    'admin-albums.html',
    'dashboard.html',
    'my-albums.html',
    'profile.html',
    'studio-contracts.html',
    'studio-invoices.html',
    'studio-photographers.html',
    'studio-customers.html',
    'studio-reports.html',
    'DEPLOY_HOSTING.md',
    'README.md',
    'css',
    'js',
    'photowedding'
)

foreach ($item in $copyItems) {
    $src = Join-Path $Root $item
    if (Test-Path $src) {
        Copy-Item $src (Join-Path $stage $item) -Recurse -Force
    }
}

$dataStage = Join-Path $stage 'data'
New-Item -ItemType Directory -Path (Join-Path $dataStage 'uploads\albums') -Force | Out-Null
Copy-Item (Join-Path $Root 'data\.htaccess') (Join-Path $dataStage '.htaccess') -Force
Copy-Item (Join-Path $Root 'data\schema.sql') (Join-Path $dataStage 'schema.sql') -Force

if (Test-Path $outZip) { Remove-Item $outZip -Force }
[System.IO.Compression.ZipFile]::CreateFromDirectory($stage, $outZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)
Remove-Item $stage -Recurse -Force
Write-Host "Created PHP Hosting package: $outZip"

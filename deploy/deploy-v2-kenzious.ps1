<#
.SYNOPSIS
  Build & Deploy độc lập cho v2.kenzious.com (tách biệt 100% với PinkAgc và kenzious.com).
  Mặc định KHÔNG ghi đè /var/www/v2.kenzious.com/shared/config.php trên VPS và hỗ trợ -DryRun / -BuildOnly.
#>
param(
    [string]$VpsHost = $env:KZ_VPS_HOST,
    [string]$VpsUser = "root",
    [string]$RemoteRoot = "/var/www/v2.kenzious.com",
    [string]$SshKeyPath = $env:KZ_SSH_KEY,
    [switch]$BuildOnly,
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$WebappDir   = Join-Path $ProjectRoot "webapp"
$ApiDir      = Join-Path $ProjectRoot "api"
$StageDir    = Join-Path $ProjectRoot ".deploy_stage"

$Key = if ($SshKeyPath) { $SshKeyPath } else { Join-Path $env:USERPROFILE ".ssh\id_ed25519" }

Write-Host "[1/4] Building Kenzious V2 WebApp (Vite + TypeScript)..." -ForegroundColor Cyan
Push-Location $WebappDir
try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "WebApp build failed." }
} finally {
    Pop-Location
}

Write-Host "[2/4] Preparing isolated release bundle..." -ForegroundColor Cyan
if (Test-Path $StageDir) { Remove-Item $StageDir -Recurse -Force }
New-Item -ItemType Directory -Force (Join-Path $StageDir "public") | Out-Null
New-Item -ItemType Directory -Force (Join-Path $StageDir "lib") | Out-Null

# Copy compiled SPA into public/
Copy-Item (Join-Path $WebappDir "dist\*") -Destination (Join-Path $StageDir "public") -Recurse -Force

# Copy PHP 8.3 API (explicitly excluding any local config.php or local sqlite data/)
Copy-Item (Join-Path $ApiDir "public\.htaccess") -Destination (Join-Path $StageDir "public\.htaccess") -Force
New-Item -ItemType Directory -Force (Join-Path $StageDir "public\api\v1") | Out-Null
Copy-Item (Join-Path $ApiDir "public\api\v1\index.php") -Destination (Join-Path $StageDir "public\api\v1\index.php") -Force
Copy-Item (Join-Path $ApiDir "lib\*") -Destination (Join-Path $StageDir "lib") -Recurse -Force
Copy-Item (Join-Path $ApiDir "config.example.php") -Destination (Join-Path $StageDir "config.example.php") -Force

Write-Host "[3/4] Checking PHP syntax in staged bundle..." -ForegroundColor Cyan
Get-ChildItem -Recurse $StageDir -Filter "*.php" | ForEach-Object {
    php -l $_.FullName | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "PHP syntax error in $($_.FullName)" }
}
Write-Host "Bundle ready at: $StageDir" -ForegroundColor Green

if ($BuildOnly) {
    Write-Host "[DONE] -BuildOnly active. Skipping remote VPS upload." -ForegroundColor Yellow
    exit 0
}

if (-not $VpsHost) {
    throw "Thieu -VpsHost (hoac dat bien moi truong KZ_VPS_HOST) khi deploy len VPS."
}

$ReleaseId = Get-Date -Format "yyyyMMdd_HHmmss"
$Target = "${VpsUser}@${VpsHost}"

if ($DryRun) {
    Write-Host "[DRY-RUN] Would upload $StageDir -> ${Target}:${RemoteRoot}/releases/${ReleaseId}" -ForegroundColor Yellow
    Write-Host "[DRY-RUN] Would symlink ${RemoteRoot}/shared/config.php -> release/config.php and switch ${RemoteRoot}/current" -ForegroundColor Yellow
    exit 0
}

Write-Host "[4/4] Packing & uploading isolated release $ReleaseId to $Target ($RemoteRoot)..." -ForegroundColor Cyan
$TmpTar = Join-Path $env:TEMP ("kz_v2_${ReleaseId}.tar.gz")
Push-Location $StageDir
try {
    & tar.exe -czf $TmpTar .
    if ($LASTEXITCODE -ne 0) { throw "tar.exe failed." }
} finally {
    Pop-Location
}

try {
    scp -i $Key -o BatchMode=yes $TmpTar "${Target}:/tmp/kz_v2_${ReleaseId}.tar.gz"
    if ($LASTEXITCODE -ne 0) { throw "SCP upload failed." }

    $remoteCmd = "set -euo pipefail; " +
        "mkdir -p ${RemoteRoot}/releases/${ReleaseId} ${RemoteRoot}/shared ${RemoteRoot}/shared/downloads ${RemoteRoot}/logs; " +
        "tar -xzf /tmp/kz_v2_${ReleaseId}.tar.gz -C ${RemoteRoot}/releases/${ReleaseId}; " +
        "rm -f /tmp/kz_v2_${ReleaseId}.tar.gz; " +
        "if [ -f ${RemoteRoot}/shared/config.php ]; then ln -sf ${RemoteRoot}/shared/config.php ${RemoteRoot}/releases/${ReleaseId}/config.php; fi; " +
        "ln -sfn ${RemoteRoot}/shared/downloads ${RemoteRoot}/releases/${ReleaseId}/public/downloads; " +
        "chown -R www-data:www-data ${RemoteRoot}/releases/${ReleaseId}; " +
        "find ${RemoteRoot}/releases/${ReleaseId} -type d -exec chmod 750 {} +; " +
        "find ${RemoteRoot}/releases/${ReleaseId} -type f -exec chmod 640 {} +; " +
        "ln -sfn ${RemoteRoot}/releases/${ReleaseId} ${RemoteRoot}/current; " +
        "ls -1dt ${RemoteRoot}/releases/* | tail -n +6 | xargs -r rm -rf; " +
        "systemctl reload php8.3-fpm || true; " +
        "systemctl reload apache2; " +
        "echo DEPLOY_OK_${ReleaseId}"

    ssh -n -i $Key -o BatchMode=yes $Target $remoteCmd
    if ($LASTEXITCODE -ne 0) { throw "Remote activation failed." }
    Write-Host "[SUCCESS] Deployed v2.kenzious.com release $ReleaseId (config.php preserved)." -ForegroundColor Green
} finally {
    if (Test-Path $TmpTar) { Remove-Item $TmpTar -Force }
}

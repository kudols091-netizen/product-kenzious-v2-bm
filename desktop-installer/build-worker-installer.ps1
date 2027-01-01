<#
.SYNOPSIS
  Builds Kenzious-Worker-Setup.exe (All-in-One Windows Installer: System Tray EXE + Bundled Node.exe + Worker v2.8.0 + Extension + Official Chromium 159 win64).
  100% isolated inside d:\Cheng\v2.kenzious.com\desktop-installer\.
#>
$ErrorActionPreference = 'Stop'

$ProjectRoot = 'd:\Cheng\v2.kenzious.com'
$InstRoot    = Join-Path $ProjectRoot 'desktop-installer'
$StageDir    = Join-Path $InstRoot 'stage'
$CacheDir    = Join-Path $InstRoot 'cache'
$DistDir     = Join-Path $InstRoot 'dist'
$CscExe      = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$IsccExe     = @(
  'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
  'C:\Program Files\Inno Setup 6\ISCC.exe',
  "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
$NodeExe     = (Get-Command node).Source
$ChromeZip   = Get-ChildItem $CacheDir -Filter 'chrome-win64-*.zip' | Sort-Object LastWriteTime -Descending | Select-Object -First 1

if (-not (Test-Path $CscExe)) { throw "Khong tim thay csc.exe tai $CscExe" }
if (-not $IsccExe) { throw "Khong tim thay Inno Setup 6 ISCC.exe" }
if (-not $ChromeZip) { throw "Khong tim thay chrome-win64-*.zip trong $CacheDir" }

Write-Host "[1/5] Preparing clean staging folder..." -ForegroundColor Cyan
if (Test-Path $StageDir) { Remove-Item $StageDir -Recurse -Force }
New-Item -ItemType Directory -Force (Join-Path $StageDir 'runtime') | Out-Null
New-Item -ItemType Directory -Force (Join-Path $StageDir 'runner') | Out-Null
New-Item -ItemType Directory -Force (Join-Path $StageDir 'extension') | Out-Null
New-Item -ItemType Directory -Force (Join-Path $StageDir 'chromium') | Out-Null
New-Item -ItemType Directory -Force $DistDir | Out-Null

Write-Host "[2/5] Generating app.ico & compiling native Kenzious-Worker.exe (System Tray, 0 console window)..." -ForegroundColor Cyan
Add-Type -AssemblyName System.Drawing
$pngPath = Join-Path $ProjectRoot 'extension\icons\icon128.png'
$icoPath = Join-Path $StageDir 'app.ico'
$pngBytes = [System.IO.File]::ReadAllBytes($pngPath)
# Valid PNG-in-ICO container (supported natively by Windows Vista/10/11 & Inno Setup 6)
$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ms)
$bw.Write([UInt16]0) # Reserved
$bw.Write([UInt16]1) # Type = ICO
$bw.Write([UInt16]1) # Count = 1
$bw.Write([Byte]128) # Width
$bw.Write([Byte]128) # Height
$bw.Write([Byte]0)   # ColorCount
$bw.Write([Byte]0)   # Reserved
$bw.Write([UInt16]1) # Planes
$bw.Write([UInt16]32)# BitCount
$bw.Write([UInt32]$pngBytes.Length)
$bw.Write([UInt32]22)# Offset
$bw.Write($pngBytes)
$bw.Flush()
[System.IO.File]::WriteAllBytes($icoPath, $ms.ToArray())
$bw.Dispose(); $ms.Dispose()

$trayCs  = Join-Path $InstRoot 'KenziousTray.cs'
$trayExe = Join-Path $StageDir 'Kenzious-Worker.exe'
& $CscExe /nologo /optimize+ /target:winexe "/win32icon:$icoPath" "/out:$trayExe" `
  /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.dll `
  $trayCs
if ($LASTEXITCODE -ne 0) { throw "Compile KenziousTray.cs failed." }
Write-Host ("Built Kenzious-Worker.exe: {0:N1} KB" -f ((Get-Item $trayExe).Length / 1KB)) -ForegroundColor Green

Write-Host "[3/5] Copying Node.exe runtime, Worker v2.8.0 (clean, zero secrets), and Extension..." -ForegroundColor Cyan
Copy-Item $NodeExe -Destination (Join-Path $StageDir 'runtime\node.exe') -Force
foreach ($rf in @('cdp-client.mjs','ig-auto-worker.mjs','mail-client.mjs','package.json','proxy-forwarder.mjs','server.mjs')) {
  Copy-Item (Join-Path $ProjectRoot "runner\$rf") -Destination (Join-Path $StageDir 'runner') -Force
}
Copy-Item (Join-Path $ProjectRoot 'extension\manifest.json') -Destination (Join-Path $StageDir 'extension') -Force
foreach ($ed in @('background','content','icons','popup')) {
  Copy-Item (Join-Path $ProjectRoot "extension\$ed") -Destination (Join-Path $StageDir 'extension') -Recurse -Force
}
Copy-Item (Join-Path $ProjectRoot 'HUONG-DAN-NHAN-SU-REG-BM3.md') -Destination $StageDir -Force

Write-Host "[4/5] Extracting bundled Chromium ($($ChromeZip.Name)) into stage\chromium\..." -ForegroundColor Cyan
$extractTmp = Join-Path $InstRoot 'cache\extracted'
if (-not (Test-Path (Join-Path $extractTmp 'chrome-win64\chrome.exe'))) {
  if (Test-Path $extractTmp) { Remove-Item $extractTmp -Recurse -Force }
  New-Item -ItemType Directory -Force $extractTmp | Out-Null
  & tar.exe -xf $ChromeZip.FullName -C $extractTmp
  if ($LASTEXITCODE -ne 0) { throw "Extract Chromium zip failed." }
}
Copy-Item (Join-Path $extractTmp 'chrome-win64\*') -Destination (Join-Path $StageDir 'chromium') -Recurse -Force
if (-not (Test-Path (Join-Path $StageDir 'chromium\chrome.exe'))) {
  throw "Missing stage\chromium\chrome.exe after copy!"
}
Write-Host "Bundled Chromium ready: $(Join-Path $StageDir 'chromium\chrome.exe')" -ForegroundColor Green

Write-Host "[5/5] Compiling Kenzious-Worker-Setup.exe via Inno Setup 6..." -ForegroundColor Cyan
& $IsccExe (Join-Path $InstRoot 'KenziousWorker.iss')
if ($LASTEXITCODE -ne 0) { throw "ISCC.exe failed." }

$setupFile = Get-Item (Join-Path $DistDir 'Kenzious-Worker-Setup.exe')
Write-Host ("SUCCESS! Installer built: {0} ({1:N1} MB)" -f $setupFile.FullName, ($setupFile.Length / 1MB)) -ForegroundColor Green

# Also generate SHA-256 verified worker-hotfix.json for 2-second (~50KB) in-place Worker self-updates
$hotfixFiles = @()
foreach ($hf in @('server.mjs','ig-auto-worker.mjs','cdp-client.mjs','mail-client.mjs','proxy-forwarder.mjs')) {
  $fp = Join-Path $ProjectRoot "runner\$hf"
  $sha = (Get-FileHash $fp -Algorithm SHA256).Hash.ToLowerInvariant()
  $hotfixFiles += [ordered]@{
    name   = $hf
    url    = "https://v2.kenzious.com/downloads/runner-files/$hf"
    sha256 = $sha
    bytes  = (Get-Item $fp).Length
  }
}
$verMatch = Select-String -Path (Join-Path $ProjectRoot 'runner\server.mjs') -Pattern "WORKER_VERSION\s*=\s*'([^']+)'"
$wVer = if ($verMatch) { $verMatch.Matches[0].Groups[1].Value } else { '2.8.2' }
$manifestObj = [ordered]@{
  version    = $wVer
  releasedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  notes      = 'Tu dong tich checkbox chon tai khoan IG khi mo khoa email Accounts Center + Cap nhat nhanh Worker 2 giay (~50KB).'
  files      = $hotfixFiles
}
$manifestJson = $manifestObj | ConvertTo-Json -Depth 4
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $DistDir 'worker-hotfix.json'), $manifestJson, $utf8NoBom)
Write-Host ("Generated worker-hotfix.json (v{0}, {1} files)" -f $wVer, $hotfixFiles.Count) -ForegroundColor Green

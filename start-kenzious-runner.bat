@echo off
title Kenzious V2 - Local CDP Auto-Worker 127.0.0.1:8789
echo ==========================================================
echo   KENZIOUS V2 - LOCAL CDP AUTO-WORKER v2.8.0
echo   Endpoint: http://127.0.0.1:8789
echo   WebApp:   https://v2.kenzious.com
echo ==========================================================

where node >nul 2>&1
if errorlevel 1 (
  echo [LOI] May chua cai Node.js - yeu cau Node.js v22 tro len.
  echo Vui long tai tai: https://nodejs.org/
  pause
  exit /b 1
)

if not exist "%~dp0runner\.runner-secret.json" (
  echo [INFO] Chua ghep noi Cloud Mail - chi can mo https://v2.kenzious.com va dang nhap.
  echo He thong se TU DONG ghep noi @kenzious.com va Kho BM3 trong 1 giay - khong can copy file tay!
  echo.
)

powershell -NoProfile -Command "try { $r = Invoke-RestMethod 'http://127.0.0.1:8789/health' -TimeoutSec 2; if ($r.ok) { exit 0 } } catch {}; exit 1" >nul 2>&1
if not errorlevel 1 (
  echo [OK] Kenzious V2 Worker dang chay san tren http://127.0.0.1:8789!
  echo Khong can mo them cua so thu 2. Hay mo https://v2.kenzious.com de su dung.
  pause
  exit /b 0
)

echo Dang khoi dong Kenzious V2 Worker... KHONG TAT CUA SO NAY KHI DANG CHAY TOOL.
node "%~dp0runner\server.mjs"
pause

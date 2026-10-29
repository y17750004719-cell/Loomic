@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
echo 停止当前项目的 Web、API 和 Worker，保留 data/ 数据。
powershell -NoProfile -Command "$root = (Get-Location).Path; $file = Join-Path $root 'data/.dev-server.pid'; if (Test-Path $file) { $runnerId = Get-Content $file; $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $runnerId) -ErrorAction SilentlyContinue; if ($p.CommandLine -like '*scripts/dev-server.mjs*') { $targetId = $runnerId; $ancestor = $p; for ($i = 0; $i -lt 8 -and $ancestor.ParentProcessId; $i++) { $ancestor = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $ancestor.ParentProcessId) -ErrorAction SilentlyContinue; if ($ancestor.Name -like 'turbo*.exe') { $targetId = $ancestor.ProcessId; break } }; taskkill /PID $targetId /T /F } }; Get-NetTCPConnection -LocalPort 3000,3001 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $_); if ($p.CommandLine -like ('*' + $root + '*')) { taskkill /PID $_ /T /F } }"
echo 已停止。再次运行 start.bat 可恢复。
pause

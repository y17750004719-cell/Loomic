@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

:: ============================================================
:: Loomic Windows 停止脚本
:: ============================================================
:: 功能：停止 Loomic 开发服务器（保留 Docker/Supabase）
:: ============================================================

echo.
echo ========================================
echo   停止 Loomic 开发服务器
echo ========================================
echo.

:: 查找并停止 Node.js 进程（pnpm dev）
echo [1/2] 查找 Loomic 进程...

set FOUND=0

for /f "tokens=2" %%a in ('tasklist /FI "IMAGENAME eq node.exe" /FO LIST ^| findstr /C:"PID:"') do (
    set PID=%%a

    :: 检查该进程的命令行是否包含 pnpm 或 loomic
    wmic process where "ProcessId=!PID!" get CommandLine 2>nul | findstr /I "pnpm loomic turbo" >nul
    if not errorlevel 1 (
        echo     发现进程 PID: !PID!
        taskkill /PID !PID! /F >nul 2>&1
        if not errorlevel 1 (
            echo     已停止 PID: !PID!
            set FOUND=1
        )
    )
)

if !FOUND! equ 0 (
    echo     未发现运行中的 Loomic 进程
)

:: 清理可能占用端口的进程
echo [2/2] 检查端口占用...

set PORT_CLEARED=0

for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000" ^| findstr "LISTENING"') do (
    echo     清理端口 3000 占用进程 PID: %%a
    taskkill /PID %%a /F >nul 2>&1
    set PORT_CLEARED=1
)

for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3001" ^| findstr "LISTENING"') do (
    echo     清理端口 3001 占用进程 PID: %%a
    taskkill /PID %%a /F >nul 2>&1
    set PORT_CLEARED=1
)

if !PORT_CLEARED! equ 0 (
    echo     端口 3000 和 3001 未被占用
)

echo.
echo ========================================
echo   停止完成
echo ========================================
echo.
echo 提示:
echo   - Loomic 开发服务器已停止
echo   - Docker Desktop 和 Supabase 仍在运行（数据保留）
echo   - 如需停止 Docker: 关闭 Docker Desktop
echo   - 如需停止 Supabase: supabase stop
echo.
pause

@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

:: ============================================================
:: Loomic Windows 环境健康检查
:: ============================================================
:: 功能：检查所有依赖和配置是否正确
:: ============================================================

echo.
echo ========================================
echo   Loomic 环境健康检查
echo ========================================
echo.

set ERRORS=0
set WARNINGS=0

:: 检查 Node.js
echo [1/6] Node.js
node --version >nul 2>&1
if errorlevel 1 (
    echo     [错误] 未安装 Node.js
    echo     需要: Node.js ^>= 20
    echo     安装: https://nodejs.org/
    set /a ERRORS+=1
) else (
    for /f "tokens=1" %%v in ('node --version') do (
        echo     [OK] 已安装: %%v
    )
)

:: 检查 pnpm
echo [2/6] pnpm
pnpm --version >nul 2>&1
if errorlevel 1 (
    echo     [错误] 未安装 pnpm
    echo     安装: npm install -g pnpm
    set /a ERRORS+=1
) else (
    for /f "tokens=1" %%v in ('pnpm --version') do (
        echo     [OK] 已安装: %%v
    )
)

:: 检查项目依赖
echo [3/6] 项目依赖
if not exist "node_modules" (
    echo     [错误] 未找到 node_modules
    echo     执行: pnpm install
    set /a ERRORS+=1
) else (
    echo     [OK] 依赖已安装
)

:: 检查环境配置
echo [4/6] 环境配置
if not exist ".env.local" (
    echo     [错误] 未找到 .env.local
    echo     执行: copy .env.example .env.local
    echo     然后编辑 .env.local 填写配置
    set /a ERRORS+=1
) else (
    echo     [OK] .env.local 存在

    :: 检查关键配置（远程数据库）
    findstr /C:"SUPABASE_URL=https://" .env.local >nul
    if errorlevel 1 (
        echo     [警告] 请配置远程 SUPABASE_URL
        set /a WARNINGS+=1
    ) else (
        echo     [OK] 已配置远程数据库
    )

    findstr /C:"SUPABASE_SERVICE_ROLE_KEY" .env.local >nul
    if errorlevel 1 (
        echo     [警告] 缺少 SUPABASE_SERVICE_ROLE_KEY
        set /a WARNINGS+=1
    )

    findstr /C:"SUPABASE_DB_URL" .env.local >nul
    if errorlevel 1 (
        echo     [警告] 缺少 SUPABASE_DB_URL
        set /a WARNINGS+=1
    )
)

:: 检查端口占用
echo [5/6] 端口检查
netstat -ano | findstr ":3000" | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo     [警告] 端口 3000 被占用
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000" ^| findstr "LISTENING"') do (
        echo     PID: %%a
    )
    set /a WARNINGS+=1
) else (
    echo     [OK] 端口 3000 可用
)

netstat -ano | findstr ":3001" | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo     [警告] 端口 3001 被占用
    for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3001" ^| findstr "LISTENING"') do (
        echo     PID: %%a
    )
    set /a WARNINGS+=1
) else (
    echo     [OK] 端口 3001 可用
)

:: 检查存储目录
echo [6/6] 存储目录
if not exist "%USERPROFILE%\.loomic\storage" (
    echo     [信息] 存储目录不存在（首次启动会自动创建）
) else (
    echo     [OK] 存储目录存在
)

:: 汇总结果
echo.
echo ========================================
echo   检查结果
echo ========================================
echo.

if !ERRORS! equ 0 (
    if !WARNINGS! equ 0 (
        echo [通过] 所有检查通过！
        echo.
        echo 可以运行 start.bat 启动项目
    ) else (
        echo [注意] 有 !WARNINGS! 个警告
        echo.
        echo 某些功能可能不可用，但可以尝试启动
    )
) else (
    echo [失败] 发现 !ERRORS! 个错误和 !WARNINGS! 个警告
    echo.
    echo 请修复上述错误后再启动项目
)

echo.
pause

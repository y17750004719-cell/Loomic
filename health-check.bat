@echo off
cd /d "%~dp0"
node scripts/health-check.mjs
pause

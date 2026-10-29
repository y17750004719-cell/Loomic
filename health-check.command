#!/bin/bash
set -eu
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$(dirname "$0")"
node scripts/health-check.mjs
printf '\n按回车键关闭此窗口...'
read -r _ || true

#!/bin/bash

# Loomic 停止脚本 - 优雅地停止所有服务但保留数据

set -u

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR" || exit 1

print_line() {
  printf '%s\n' "$1"
}

pause_before_exit() {
  printf '\n按回车键关闭此窗口...'
  read -r _ || true
}

print_line ""
print_line "Loomic 服务停止脚本"
print_line "==================="
print_line ""

# ── Stop Loomic services ──────────────────────────────────────
print_line "【1/2】停止 Loomic 服务（Web/API/Worker）..."

WEB_PORT=3000
API_PORT=3001

stopped_any=0

for port in $WEB_PORT $API_PORT; do
  pids="$(lsof -nP -t -iTCP:$port -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$pids" ]]; then
    print_line "停止端口 $port 的进程："
    echo "$pids" | while read -r pid; do
      cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
      print_line "  PID $pid: $cmd"
      kill -TERM "$pid" 2>/dev/null || true
    done
    stopped_any=1
  fi
done

if [[ "$stopped_any" -eq 0 ]]; then
  print_line "✓ Loomic 服务未运行"
else
  sleep 2
  print_line "✓ Loomic 服务已停止"
fi

# ── Stop Supabase ─────────────────────────────────────────────
print_line ""
print_line "【2/2】停止 Supabase 本地数据库..."

if ! command -v supabase >/dev/null 2>&1; then
  print_line "✓ Supabase CLI 未安装，跳过"
else
  if supabase status 2>/dev/null | grep -q "API URL"; then
    print_line "正在停止 Supabase..."
    if supabase stop >/dev/null 2>&1; then
      print_line "✓ Supabase 已停止（数据已保留）"
    else
      print_line "警告：Supabase 停止失败"
    fi
  else
    print_line "✓ Supabase 未运行"
  fi
fi

print_line ""
print_line "════════════════════════════════════════════"
print_line "所有服务已停止。"
print_line "数据已保留，下次启动 start.command 会恢复。"
print_line ""
print_line "提示：Docker Desktop 仍在运行（省资源）"
print_line "如需完全关闭，请手动退出 Docker Desktop。"
print_line "════════════════════════════════════════════"

pause_before_exit

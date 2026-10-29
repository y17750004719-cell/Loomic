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
print_line "【1/1】停止 Loomic 服务（Web/API/Worker）..."

WEB_PORT=3000
API_PORT=3001

stopped_any=0

pid_file="$ROOT_DIR/data/.dev-server.pid"
if [[ -f "$pid_file" ]]; then
  pid="$(cat "$pid_file")"
  if [[ "$pid" =~ ^[0-9]+$ ]]; then
    cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
    cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null || true)"
    if [[ "$cmd" == *"scripts/dev-server.mjs"* && "$cwd" == *"$ROOT_DIR"* ]]; then
      kill -TERM "$pid" 2>/dev/null || true
      stopped_any=1
    fi
  fi
fi

for port in $WEB_PORT $API_PORT; do
  pids="$(lsof -nP -t -iTCP:$port -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$pids" ]]; then
    print_line "停止端口 $port 的进程："
    echo "$pids" | while read -r pid; do
      cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
      cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null || true)"
      [[ "$cwd" == *"$ROOT_DIR"* ]] || continue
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

print_line ""
print_line "Loomic 已停止，项目 data/ 中的数据已保留。"
print_line "再次运行 start.command 即可恢复。"

pause_before_exit

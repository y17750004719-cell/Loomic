#!/bin/bash

# Loomic macOS development launcher.
# This file is intentionally conservative: it validates the local setup but
# never installs dependencies, creates .env.local, or prints secret values.

set -u

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR" || exit 1

readonly WEB_PORT=3000
readonly API_PORT=3001
readonly ENV_FILE="$ROOT_DIR/.env.local"

print_line() {
  printf '%s\n' "$1"
}

pause_before_exit() {
  printf '\n按回车键关闭此窗口...'
  read -r _ || true
}

env_value() {
  local key="$1"
  local line value

  line="$(awk -v key="$key" '
    $0 ~ "^[[:space:]]*" key "[[:space:]]*=" { value = $0 }
    END { print value }
  ' "$ENV_FILE" 2>/dev/null)"

  [[ -n "$line" ]] || return 1
  value="${line#*=}"
  value="${value%%#*}"
  value="$(printf '%s' "$value" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
  if [[ "$value" == \"*\" && "$value" == *\" ]]; then
    value="${value:1:${#value}-2}"
  elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
    value="${value:1:${#value}-2}"
  fi
  [[ -n "$value" ]] || return 1
  printf '%s' "$value"
}

is_placeholder() {
  local value="$1"
  [[ "$value" =~ ^(your-|YOUR_|your_|<|>) ]] && return 0
  [[ "$value" == *"YOUR_PROJECT"* || "$value" == *"your-project"* ]] && return 0
  [[ "$value" == *"your-"* || "$value" == *"replace-me"* ]] && return 0
  return 1
}

missing=()
add_missing() {
  missing+=("$1")
}

require_env() {
  local key="$1"
  local value
  value="$(env_value "$key" 2>/dev/null || true)"
  if [[ -z "$value" ]] || is_placeholder "$value"; then
    add_missing "$key"
  fi
}

print_line ""
print_line "Loomic 开发环境启动器"
print_line "===================="
print_line "项目目录：$ROOT_DIR"
print_line ""

if ! command -v pnpm >/dev/null 2>&1; then
  print_line "错误：未找到 pnpm。请先安装 pnpm 10，再重新运行此文件。"
  pause_before_exit
  exit 1
fi

if [[ ! -f "$ROOT_DIR/package.json" ]]; then
  print_line "错误：未找到项目根目录 package.json。"
  pause_before_exit
  exit 1
fi

if [[ ! -d "$ROOT_DIR/node_modules" ]]; then
  print_line "错误：未找到 node_modules。请在项目根目录执行："
  print_line "  pnpm install"
  pause_before_exit
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  print_line "错误：未找到 .env.local。请先执行："
  print_line "  cp .env.example .env.local"
  print_line "然后填写 Supabase 和 AI Provider 配置。"
  pause_before_exit
  exit 1
fi

for key in \
  NEXT_PUBLIC_SUPABASE_URL \
  NEXT_PUBLIC_SUPABASE_ANON_KEY \
  SUPABASE_URL \
  SUPABASE_ANON_KEY \
  SUPABASE_SERVICE_ROLE_KEY \
  SUPABASE_DB_URL \
  SUPABASE_PROJECT_ID; do
  require_env "$key"
done

provider_configured=0
for key in OPENAI_API_KEY GOOGLE_API_KEY GOOGLE_VERTEX_PROJECT; do
  value="$(env_value "$key" 2>/dev/null || true)"
  if [[ -n "$value" ]] && ! is_placeholder "$value"; then
    provider_configured=1
    break
  fi
done

if [[ "$provider_configured" -eq 0 ]]; then
  add_missing "OPENAI_API_KEY 或 GOOGLE_API_KEY 或 GOOGLE_VERTEX_PROJECT（至少一项）"
fi

if [[ "${#missing[@]}" -gt 0 ]]; then
  print_line "错误：.env.local 中缺少有效配置："
  for key in "${missing[@]}"; do
    print_line "  - $key"
  done
  print_line ""
  print_line "请参考 .env.example 填写配置后再运行此文件。"
  pause_before_exit
  exit 1
fi

for port in "$WEB_PORT" "$API_PORT"; do
  port_processes="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  if [[ -n "$port_processes" ]]; then
    print_line "错误：端口 $port 已被占用，未启动 Loomic。"
    print_line "$port_processes"
    print_line "请停止占用该端口的服务后再重试。"
    pause_before_exit
    exit 1
  fi
done

child_pids() {
  pgrep -P "$1" 2>/dev/null || true
}

terminate_tree() {
  local parent="$1"
  local child
  for child in $(child_pids "$parent"); do
    terminate_tree "$child"
  done
  kill -TERM "$parent" 2>/dev/null || true
}

DEV_PID=""
cleanup() {
  local status=$?
  trap - EXIT INT TERM
  if [[ -n "$DEV_PID" ]] && kill -0 "$DEV_PID" 2>/dev/null; then
    print_line ""
    print_line "正在停止 Loomic 服务..."
    terminate_tree "$DEV_PID"
    wait "$DEV_PID" 2>/dev/null || true
  fi
  exit "$status"
}

trap 'exit 130' INT TERM
trap cleanup EXIT

print_line "检查通过，正在启动 Web、API 和 Worker..."
print_line "日志将在此窗口持续显示。按 Ctrl+C 可停止全部服务。"
print_line ""

pnpm dev &
DEV_PID=$!

web_ready=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 2 -o /dev/null "http://127.0.0.1:$WEB_PORT" 2>/dev/null; then
    web_ready=1
    break
  fi
  sleep 1
done

if [[ "$web_ready" -eq 1 ]]; then
  print_line ""
  print_line "Web 已就绪，正在打开 http://localhost:$WEB_PORT"
  open "http://localhost:$WEB_PORT"
else
  print_line ""
  print_line "提示：等待 Web 超时，服务仍在运行，请查看上方日志。"
fi

wait "$DEV_PID"

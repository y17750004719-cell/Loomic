#!/bin/bash

# Loomic macOS development launcher.
# This file is intentionally conservative: it validates the local setup but
# never installs dependencies, creates .env.local, or prints secret values.

set -u

# Finder does not always inherit the interactive shell PATH. Include the
# standard user and Homebrew locations used by Node.js and Corepack first.
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR" || exit 1

# Finder-launched .command files may not inherit the user's interactive shell
# PATH. Resolve pnpm directly, with Corepack as the fallback for projects that
# declare a packageManager version in package.json.
PNPM_CMD=()
# Prefer Corepack so the packageManager version declared by this project is
# used even when another pnpm version appears earlier in Finder's PATH.
if command -v corepack >/dev/null 2>&1; then
  PNPM_CMD=("$(command -v corepack)" pnpm)
elif [[ -x "/usr/local/bin/corepack" ]]; then
  PNPM_CMD=("/usr/local/bin/corepack" pnpm)
elif [[ -x "/opt/homebrew/bin/corepack" ]]; then
  PNPM_CMD=("/opt/homebrew/bin/corepack" pnpm)
elif command -v pnpm >/dev/null 2>&1; then
  PNPM_CMD=("$(command -v pnpm)")
elif [[ -x "/opt/homebrew/bin/pnpm" ]]; then
  PNPM_CMD=("/opt/homebrew/bin/pnpm")
elif [[ -x "/usr/local/bin/pnpm" ]]; then
  PNPM_CMD=("/usr/local/bin/pnpm")
fi

readonly WEB_PORT=3000
readonly API_PORT=3001
readonly ENV_FILE="$ROOT_DIR/.env.local"
readonly PORT_CLEANUP_POLLS=25
readonly PORT_CLEANUP_INTERVAL=0.2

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

# ── Check Docker ──────────────────────────────────────────────
print_line "【1/5】检查 Docker 状态..."

if ! command -v docker >/dev/null 2>&1; then
  print_line "错误：未找到 Docker。Supabase 本地开发需要 Docker Desktop。"
  print_line "下载地址：https://www.docker.com/products/docker-desktop"
  pause_before_exit
  exit 1
fi

if ! docker ps >/dev/null 2>&1; then
  print_line "Docker 未运行，正在启动 Docker Desktop..."
  open -a Docker

  docker_ready=0
  for i in $(seq 1 30); do
    if docker ps >/dev/null 2>&1; then
      docker_ready=1
      break
    fi
    printf "."
    sleep 1
  done
  printf "\n"

  if [[ "$docker_ready" -eq 0 ]]; then
    print_line "错误：Docker 启动超时。请手动启动 Docker Desktop 后重试。"
    pause_before_exit
    exit 1
  fi
  print_line "✓ Docker 已启动"
else
  print_line "✓ Docker 已运行"
fi

# ── Check Supabase CLI ────────────────────────────────────────
print_line ""
print_line "【2/5】检查 Supabase CLI..."

if ! command -v supabase >/dev/null 2>&1; then
  print_line "错误：未找到 Supabase CLI。请先安装："
  print_line "  brew install supabase/tap/supabase"
  pause_before_exit
  exit 1
fi
print_line "✓ Supabase CLI 已安装"

# ── Start Supabase ────────────────────────────────────────────
print_line ""
print_line "【3/5】启动 Supabase 本地数据库..."

supabase_running=0
if supabase status 2>/dev/null | grep -q "API URL"; then
  supabase_running=1
  print_line "✓ Supabase 已运行"
else
  print_line "正在启动 Supabase..."
  if supabase start >/dev/null 2>&1; then
    supabase_running=1
    print_line "✓ Supabase 启动成功"
  else
    print_line "警告：Supabase 启动失败，尝试继续（如果使用远程数据库）"
  fi
fi

if [[ "$supabase_running" -eq 1 ]]; then
  print_line ""
  supabase status 2>/dev/null | grep -E "API URL|DB URL" | head -2 || true
fi

print_line ""
print_line "【4/5】检查依赖和环境变量..."

if [[ "${#PNPM_CMD[@]}" -eq 0 ]]; then
  print_line "错误：未找到 pnpm 或 Corepack。请先安装 Node.js 22+，再重新运行此文件。"
  pause_before_exit
  exit 1
fi

# Workspace lifecycle scripts call `pnpm` themselves. Put a temporary shim
# first so those nested calls use the same Corepack-selected version too.
PNPM_SHIM_DIR="${TMPDIR:-/tmp}/loomic-pnpm-bin-$$"
mkdir -p "$PNPM_SHIM_DIR"
if [[ "${#PNPM_CMD[@]}" -gt 1 ]]; then
  "${PNPM_CMD[0]}" enable --install-directory "$PNPM_SHIM_DIR"
else
  ln -s "${PNPM_CMD[0]}" "$PNPM_SHIM_DIR/pnpm"
fi
export PATH="$PNPM_SHIM_DIR:$PATH"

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
  SUPABASE_URL \
  SUPABASE_SERVICE_ROLE_KEY \
  SUPABASE_DB_URL; do
  require_env "$key"
done

provider_configured=0
for key in GOOGLE_API_KEY GOOGLE_VERTEX_PROJECT; do
  value="$(env_value "$key" 2>/dev/null || true)"
  if [[ -n "$value" ]] && ! is_placeholder "$value"; then
    provider_configured=1
    break
  fi
done

if [[ "$provider_configured" -eq 0 ]] && [[ "$(env_value LOOMIC_PROVIDER_CHANGE2PRO_ENABLED 2>/dev/null || true)" == "true" ]] && [[ -n "$(env_value LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL 2>/dev/null || true)" ]]; then
  for suffix in CHAT_RESPONSES CHAT_GEMINI; do
    route_enabled="$(env_value "LOOMIC_PROVIDER_CHANGE2PRO_${suffix}_ENABLED" 2>/dev/null || true)"
    route_key="$(env_value "LOOMIC_PROVIDER_CHANGE2PRO_${suffix}_API_KEY" 2>/dev/null || true)"
    route_models="$(env_value "LOOMIC_PROVIDER_CHANGE2PRO_${suffix}_MODELS" 2>/dev/null || true)"
    if [[ "$route_enabled" != "false" ]] && [[ -n "$route_key" ]] && ! is_placeholder "$route_key" && [[ -n "$route_models" ]]; then
      provider_configured=1
      break
    fi
  done
fi

if [[ "$provider_configured" -eq 0 ]]; then
  add_missing "LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_API_KEY、LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI_API_KEY 或官方 Google 配置（至少一项）"
fi

# A selected route must have credentials for that specific provider connection.
default_model="$(env_value LOOMIC_AGENT_MODEL 2>/dev/null || true)"
case "$default_model" in
  change2pro/responses:*)
    require_env "LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_API_KEY"
    ;;
  change2pro/gemini:*)
    require_env "LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI_API_KEY"
    ;;
  google:*)
    google_key="$(env_value GOOGLE_API_KEY 2>/dev/null || true)"
    google_project="$(env_value GOOGLE_VERTEX_PROJECT 2>/dev/null || true)"
    if [[ -z "$google_key" && -z "$google_project" ]]; then
      add_missing "GOOGLE_API_KEY 或 GOOGLE_VERTEX_PROJECT（官方 Google 路由）"
    fi
    ;;
esac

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

NEXT_PUBLIC_SERVER_BASE_URL_VALUE="$(env_value NEXT_PUBLIC_SERVER_BASE_URL 2>/dev/null || true)"
if [[ -n "$NEXT_PUBLIC_SERVER_BASE_URL_VALUE" ]]; then
  export NEXT_PUBLIC_SERVER_BASE_URL="$NEXT_PUBLIC_SERVER_BASE_URL_VALUE"
fi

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

if ! command -v lsof >/dev/null 2>&1; then
  print_line "错误：未找到 lsof，无法安全清理 Web/API 端口。"
  pause_before_exit
  exit 1
fi

port_pids() {
  local port="$1"
  lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | awk 'NF && !seen[$0]++'
}

process_command() {
  local pid="$1"
  ps -p "$pid" -o command= 2>/dev/null | sed 's/^[[:space:]]*//'
}

is_dev_process() {
  local command="$1"
  [[ "$command" == *"next dev"* ]] ||
    [[ "$command" == *"node --watch"* ]] ||
    [[ "$command" == *"sh -c node --watch"* ]] ||
    [[ "$command" == *"turbo run dev"* ]] ||
    [[ "$command" == *"pnpm.mjs run dev"* ]] ||
    [[ "$command" == *"pnpm run dev"* ]]
}

port_shutdown_pids() {
  local port="$1"
  local listener parent command
  local listeners
  listeners="$(port_pids "$port")"
  printf '%s\n' "$listeners"

  while IFS= read -r listener; do
    [[ -n "$listener" ]] || continue
    parent="$(ps -p "$listener" -o ppid= 2>/dev/null | tr -d ' ')"
    while [[ -n "$parent" && "$parent" -gt 1 ]]; do
      command="$(process_command "$parent")"
      if ! is_dev_process "$command"; then
        break
      fi
      printf '%s\n' "$parent"
      parent="$(ps -p "$parent" -o ppid= 2>/dev/null | tr -d ' ')"
    done
  done <<< "$listeners" | awk 'NF && !seen[$0]++'
}

describe_port_processes() {
  local port="$1"
  local pid command
  while IFS= read -r pid; do
    [[ -n "$pid" ]] || continue
    command="$(process_command "$pid")"
    print_line "  PID ${pid}${command:+：${command}}"
  done <<< "$(port_pids "$port")"
}

signal_port_processes() {
  local port="$1"
  local signal="$2"
  local pid command
  local failed=0
  while IFS= read -r pid; do
    [[ -n "$pid" ]] || continue
    command="$(process_command "$pid")"
    if kill -"$signal" "$pid" 2>/dev/null; then
      print_line "  已发送 ${signal}：PID ${pid}${command:+（${command}）}"
    elif kill -0 "$pid" 2>/dev/null; then
      print_line "  错误：无法向 PID ${pid} 发送 ${signal}${command:+（${command}）}"
      failed=1
    fi
  done <<< "$(port_shutdown_pids "$port")"
  [[ "$failed" -eq 0 ]]
}

wait_for_port_clear() {
  local port="$1"
  local empty_checks=0
  local _
  for _ in $(seq 1 "$PORT_CLEANUP_POLLS"); do
    if [[ -z "$(port_pids "$port")" ]]; then
      empty_checks=$((empty_checks + 1))
      if [[ "$empty_checks" -ge 2 ]]; then
        return 0
      fi
    else
      empty_checks=0
    fi
    sleep "$PORT_CLEANUP_INTERVAL"
  done
  return 1
}

clear_port() {
  local port="$1"
  local pids
  pids="$(port_pids "$port")"
  if [[ -z "$pids" ]]; then
    print_line "端口 ${port} 未被占用。"
    return 0
  fi

  print_line "端口 ${port} 已被占用，准备清理："
  describe_port_processes "$port"

  if ! signal_port_processes "$port" TERM; then
    print_line "错误：无法停止端口 ${port} 的占用进程。"
    return 1
  fi

  if wait_for_port_clear "$port"; then
    print_line "端口 ${port} 已释放。"
    return 0
  fi

  print_line "端口 ${port} 在等待后仍被占用，发送 KILL："
  if ! signal_port_processes "$port" KILL; then
    print_line "错误：无法强制停止端口 ${port} 的占用进程。"
    describe_port_processes "$port"
    return 1
  fi

  if ! wait_for_port_clear "$port"; then
    print_line "错误：端口 ${port} 清理失败，仍有进程监听："
    describe_port_processes "$port"
    return 1
  fi

  print_line "端口 ${port} 已强制释放。"
}

print_line ""
print_line "【5/5】清理端口和启动服务..."
print_line ""

for port in "$WEB_PORT" "$API_PORT"; do
  if ! clear_port "$port"; then
    print_line "未启动 Loomic，请先处理上述端口清理失败。"
    pause_before_exit
    exit 1
  fi
done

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

"${PNPM_CMD[@]}" dev &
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

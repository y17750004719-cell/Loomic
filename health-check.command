#!/bin/bash

# Loomic 健康检查脚本 - 诊断开发环境问题

set -u

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT_DIR" || exit 1

print_line() {
  printf '%s\n' "$1"
}

check_mark="✓"
cross_mark="✗"
warn_mark="⚠"

print_line ""
print_line "════════════════════════════════════════════"
print_line "       Loomic 开发环境健康检查"
print_line "════════════════════════════════════════════"
print_line ""

issues=0

# ── System Requirements ───────────────────────────────────────
print_line "【系统要求】"

# Node.js
if command -v node >/dev/null 2>&1; then
  node_version="$(node -v)"
  if [[ "${node_version#v}" > "20" ]]; then
    print_line "  $check_mark Node.js: $node_version"
  else
    print_line "  $warn_mark Node.js: $node_version（建议 >= 20）"
    issues=$((issues + 1))
  fi
else
  print_line "  $cross_mark Node.js 未安装"
  issues=$((issues + 1))
fi

# pnpm
if command -v pnpm >/dev/null 2>&1; then
  pnpm_version="$(pnpm -v)"
  print_line "  $check_mark pnpm: $pnpm_version"
else
  print_line "  $cross_mark pnpm 未安装"
  print_line "     → 安装：npm install -g pnpm"
  issues=$((issues + 1))
fi

# Docker
if command -v docker >/dev/null 2>&1; then
  if docker ps >/dev/null 2>&1; then
    docker_version="$(docker version --format '{{.Server.Version}}' 2>/dev/null)"
    print_line "  $check_mark Docker: $docker_version (运行中)"
  else
    print_line "  $warn_mark Docker 已安装但未运行"
    print_line "     → 启动：open -a Docker"
    issues=$((issues + 1))
  fi
else
  print_line "  $cross_mark Docker 未安装"
  print_line "     → 下载：https://www.docker.com/products/docker-desktop"
  issues=$((issues + 1))
fi

# Supabase CLI
if command -v supabase >/dev/null 2>&1; then
  supabase_version="$(supabase --version 2>&1 | head -1)"
  print_line "  $check_mark Supabase CLI: $supabase_version"
else
  print_line "  $cross_mark Supabase CLI 未安装"
  print_line "     → 安装：brew install supabase/tap/supabase"
  issues=$((issues + 1))
fi

# ── Project Dependencies ──────────────────────────────────────
print_line ""
print_line "【项目依赖】"

if [[ -d "$ROOT_DIR/node_modules" ]]; then
  print_line "  $check_mark node_modules 已安装"
else
  print_line "  $cross_mark node_modules 缺失"
  print_line "     → 安装：pnpm install"
  issues=$((issues + 1))
fi

# ── Environment Configuration ─────────────────────────────────
print_line ""
print_line "【环境配置】"

if [[ -f "$ROOT_DIR/.env.local" ]]; then
  print_line "  $check_mark .env.local 存在"

  # Check critical variables
  critical_vars=(
    "SUPABASE_URL"
    "SUPABASE_SERVICE_ROLE_KEY"
    "SUPABASE_DB_URL"
  )

  for var in "${critical_vars[@]}"; do
    if grep -q "^${var}=" "$ROOT_DIR/.env.local" 2>/dev/null; then
      value="$(grep "^${var}=" "$ROOT_DIR/.env.local" | cut -d'=' -f2 | tr -d '"' | tr -d "'")"
      if [[ -n "$value" ]] && [[ "$value" != *"YOUR_"* ]] && [[ "$value" != *"your-"* ]]; then
        print_line "  $check_mark $var 已配置"
      else
        print_line "  $warn_mark $var 为占位符，需要填写"
        issues=$((issues + 1))
      fi
    else
      print_line "  $cross_mark $var 缺失"
      issues=$((issues + 1))
    fi
  done
else
  print_line "  $cross_mark .env.local 不存在"
  print_line "     → 创建：cp .env.example .env.local"
  issues=$((issues + 1))
fi

# ── Supabase Status ───────────────────────────────────────────
print_line ""
print_line "【Supabase 状态】"

if command -v supabase >/dev/null 2>&1; then
  if supabase status 2>/dev/null | grep -q "API URL"; then
    print_line "  $check_mark Supabase 运行中"
    print_line ""
    supabase status 2>/dev/null | grep -E "API URL|DB URL|Studio URL" | sed 's/^/     /'
  else
    print_line "  $warn_mark Supabase 未运行"
    print_line "     → 启动：supabase start"
  fi
else
  print_line "  $cross_mark Supabase CLI 未安装（已在上方提示）"
fi

# ── Port Status ───────────────────────────────────────────────
print_line ""
print_line "【端口状态】"

check_port() {
  local port=$1
  local name=$2
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    local pid="$(lsof -nP -t -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | head -1)"
    local cmd="$(ps -p "$pid" -o command= 2>/dev/null | cut -c1-50)"
    print_line "  $check_mark $name ($port): 运行中"
    print_line "     → PID $pid: $cmd"
  else
    print_line "  $cross_mark $name ($port): 未运行"
  fi
}

check_port 3000 "Web"
check_port 3001 "API"
check_port 54321 "Supabase API"
check_port 54323 "Supabase Studio"

# ── Docker Resources ──────────────────────────────────────────
print_line ""
print_line "【Docker 资源】"

if docker ps >/dev/null 2>&1; then
  supabase_containers="$(docker ps --format '{{.Names}}' 2>/dev/null | grep supabase || true)"
  if [[ -n "$supabase_containers" ]]; then
    print_line "  $check_mark Supabase 容器运行中"
    print_line ""
    docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}" 2>/dev/null | grep -E "NAME|supabase" | sed 's/^/     /'
  else
    print_line "  $warn_mark 无 Supabase 容器运行"
  fi
else
  print_line "  $cross_mark Docker 未运行（已在上方提示）"
fi

# ── Disk Space ────────────────────────────────────────────────
print_line ""
print_line "【磁盘空间】"

if command -v df >/dev/null 2>&1; then
  disk_usage="$(df -h "$ROOT_DIR" | tail -1 | awk '{print $5 " 已使用，剩余 " $4}')"
  print_line "  $check_mark $disk_usage"
fi

if command -v docker >/dev/null 2>&1 && docker ps >/dev/null 2>&1; then
  docker_size="$(docker system df --format 'table {{.Type}}\t{{.Size}}' 2>/dev/null | grep -E "Images|Containers|Volumes" | sed 's/^/     /')"
  if [[ -n "$docker_size" ]]; then
    print_line ""
    print_line "  Docker 占用："
    echo "$docker_size"
  fi
fi

# ── Summary ───────────────────────────────────────────────────
print_line ""
print_line "════════════════════════════════════════════"

if [[ "$issues" -eq 0 ]]; then
  print_line "✓ 环境健康，可以开始开发！"
  print_line ""
  print_line "启动项目："
  print_line "  ./start.command"
else
  print_line "⚠ 发现 $issues 个问题，请先解决上述标记为 $cross_mark 和 $warn_mark 的项。"
  print_line ""
  print_line "快速修复："
  print_line "  1. 安装缺失的工具（见上方提示）"
  print_line "  2. pnpm install"
  print_line "  3. cp .env.example .env.local && nano .env.local"
  print_line "  4. ./start.command"
fi

print_line "════════════════════════════════════════════"
print_line ""

exit "$issues"

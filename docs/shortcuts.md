# Loomic 开发便捷命令

## 快速命令（添加到 ~/.zshrc 或 ~/.bashrc）

```bash
# 添加 Loomic 项目路径
export LOOMIC_PATH="/Volumes/ZO/Loomic"

# 快速启动
alias loomic-start="cd $LOOMIC_PATH && ./start.command"

# 快速停止
alias loomic-stop="cd $LOOMIC_PATH && ./stop.command"

# 快速进入项目目录
alias cdl="cd $LOOMIC_PATH"

# Supabase 快捷命令
alias sb-start="cd $LOOMIC_PATH && supabase start"
alias sb-stop="cd $LOOMIC_PATH && supabase stop"
alias sb-status="cd $LOOMIC_PATH && supabase status"
alias sb-studio="open http://127.0.0.1:54323"  # 打开 Supabase Studio

# 查看日志
alias loomic-logs-web="cd $LOOMIC_PATH && pnpm --filter @loomic/web dev"
alias loomic-logs-api="cd $LOOMIC_PATH && pnpm --filter @loomic/server dev:server"

# 数据库管理
alias sb-reset="cd $LOOMIC_PATH && supabase db reset"
alias sb-migrations="cd $LOOMIC_PATH && supabase migration list"
alias sb-backup="cd $LOOMIC_PATH && supabase db dump --local > backup-\$(date +%Y%m%d-%H%M%S).sql"
```

## 使用方法

### 1. 添加到 Shell 配置

```bash
# 编辑配置文件
nano ~/.zshrc

# 粘贴上面的命令
# 保存并退出（Ctrl+X, Y, Enter）

# 重新加载配置
source ~/.zshrc
```

### 2. 使用快捷命令

```bash
# 从任何目录启动 Loomic
loomic-start

# 停止 Loomic
loomic-stop

# 快速进入项目
cdl

# 查看 Supabase 状态
sb-status

# 打开 Supabase Studio（数据库管理界面）
sb-studio

# 备份数据库
sb-backup
```

---

## 更多便捷脚本

### 完整状态检查

```bash
#!/bin/bash
# 保存为 check.sh

echo "【Docker 状态】"
docker ps 2>/dev/null | grep supabase || echo "Supabase 容器未运行"

echo ""
echo "【Supabase 状态】"
supabase status 2>/dev/null || echo "Supabase 未启动"

echo ""
echo "【Loomic 端口】"
lsof -nP -iTCP:3000 -sTCP:LISTEN 2>/dev/null | grep -v PID || echo "Web (3000) 未运行"
lsof -nP -iTCP:3001 -sTCP:LISTEN 2>/dev/null | grep -v PID || echo "API (3001) 未运行"

echo ""
echo "【Docker 资源占用】"
docker stats --no-stream 2>/dev/null | grep supabase || echo "无数据"
```

### 快速清理

```bash
#!/bin/bash
# 保存为 clean.sh

echo "清理 Loomic 缓存和临时文件..."

cd /Volumes/ZO/Loomic

# 清理 node_modules（可选，重新安装需要时间）
# rm -rf node_modules apps/*/node_modules packages/*/node_modules

# 清理构建产物
rm -rf apps/web/.next
rm -rf apps/server/dist
rm -rf .turbo

# 清理日志
rm -rf apps/server/logs/*.log

# 清理 Docker 未使用资源
docker system prune -f

echo "清理完成！"
```

---

## Alfred/Raycast 快捷启动（可选）

### Alfred Workflow

创建 Shell Script 工作流：

```bash
# Loomic Start
osascript -e 'tell app "Terminal" to do script "cd /Volumes/ZO/Loomic && ./start.command"'

# Loomic Stop
osascript -e 'tell app "Terminal" to do script "cd /Volumes/ZO/Loomic && ./stop.command"'
```

### Raycast Script Command

```bash
#!/bin/bash

# Required parameters:
# @raycast.schemaVersion 1
# @raycast.title Start Loomic
# @raycast.mode compact

# Optional parameters:
# @raycast.icon 🎨

cd /Volumes/ZO/Loomic && ./start.command
```

---

## VS Code 任务（可选）

在 `.vscode/tasks.json` 添加：

```json
{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "Start Loomic",
      "type": "shell",
      "command": "./start.command",
      "problemMatcher": [],
      "group": {
        "kind": "build",
        "isDefault": true
      }
    },
    {
      "label": "Stop Loomic",
      "type": "shell",
      "command": "./stop.command",
      "problemMatcher": []
    },
    {
      "label": "Supabase Studio",
      "type": "shell",
      "command": "open http://127.0.0.1:54323",
      "problemMatcher": []
    }
  ]
}
```

然后：`Cmd+Shift+P` → `Tasks: Run Task` → `Start Loomic`

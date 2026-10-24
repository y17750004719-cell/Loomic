# Loomic Docker + Supabase 优化方案总结

## 📦 已完成的优化

### 1. 增强的启动脚本 (`start.command`)

**新增功能**：
- ✅ 自动检测并启动 Docker Desktop
- ✅ 自动检测并启动 Supabase 本地数据库
- ✅ 5 步可视化进度显示
- ✅ 错误诊断和修复提示

**使用方法**：
```bash
./start.command
# 或双击文件
```

### 2. 优雅停止脚本 (`stop.command`)

**功能**：
- 停止 Loomic 服务（Web/API/Worker）
- 停止 Supabase 数据库
- **保留所有数据**（画布项目不丢失）
- Docker Desktop 可以保持运行（省资源）

**使用方法**：
```bash
./stop.command
```

### 3. 健康检查脚本 (`health-check.command`)

**检查项目**：
- 系统依赖（Node.js, pnpm, Docker, Supabase CLI）
- 项目依赖（node_modules）
- 环境配置（.env.local）
- Supabase 运行状态
- 端口占用情况
- Docker 资源占用
- 磁盘空间

**使用方法**：
```bash
./health-check.command
```

### 4. 文档

#### `docs/docker-optimization.md`
- Docker Desktop 资源优化配置
- 降低内存和 CPU 占用
- 自动启动优化
- 清理占用空间
- 性能对比数据

#### `docs/shortcuts.md`
- Shell 别名（快速命令）
- Alfred/Raycast 快捷启动
- VS Code 任务集成
- 实用脚本合集

---

## 🚀 日常开发流程

### 推荐工作流

```bash
# 早上开始工作
./start.command        # 自动启动 Docker + Supabase + Loomic（20-30秒）
                       # 或双击文件

# 工作中...
# 浏览器访问 http://localhost:3000

# 晚上下班
./stop.command         # 停止所有服务，保留数据（5秒）
```

### 故障排查

```bash
# 检查环境状态
./health-check.command

# 手动启动 Supabase
supabase start

# 查看 Supabase 状态
supabase status

# 打开 Supabase Studio（数据库管理界面）
open http://127.0.0.1:54323
```

---

## 💡 优化效果

| 场景 | 优化前 | 优化后 |
|------|--------|--------|
| **启动流程** | 5 步手动命令 | 1 次双击 |
| **Docker 启动检测** | 手动判断 | 自动检测并启动 |
| **Supabase 启动** | 手动执行 | 自动检测并启动 |
| **错误诊断** | 看日志猜测 | 健康检查脚本 |
| **停止服务** | Ctrl+C + 手动停 Supabase | 1 条命令 |
| **资源占用（优化配置后）** | ~2.5 GB | ~1.5 GB |

---

## 📋 下一步优化（可选）

### 1. 添加 Shell 别名

编辑 `~/.zshrc`：

```bash
# Loomic 快捷命令
export LOOMIC_PATH="/Volumes/ZO/Loomic"
alias loomic-start="cd $LOOMIC_PATH && ./start.command"
alias loomic-stop="cd $LOOMIC_PATH && ./stop.command"
alias loomic-check="cd $LOOMIC_PATH && ./health-check.command"
alias sb-studio="open http://127.0.0.1:54323"
```

然后：

```bash
source ~/.zshrc

# 从任何目录启动
loomic-start
```

### 2. 配置 Docker Desktop 资源限制

```
Docker Desktop → Settings → Resources
- CPUs: 2（降低到 2 核）
- Memory: 4GB（降低到 4GB）
```

### 3. 取消 Docker 开机自动启动

```
Settings → General 
→ 取消勾选 "Start Docker Desktop when you sign in"
```

**好处**：不开发时不占资源  
**坏处**：需要手动启动（但 `start.command` 已自动化）

---

## 🔧 Docker vs 原生 PostgreSQL 对比

| 维度 | Docker (Supabase CLI) | 原生 PostgreSQL |
|------|-----------------------|-----------------|
| **数据恢复** | ✅ 立即恢复 | ❌ 需要导出导入 |
| **安装难度** | ✅ 一键启动 | ❌ 手动配置扩展 |
| **资源占用** | ⚠️ ~1.5 GB | ✅ ~500 MB |
| **工具** | ✅ Studio UI | ❌ 无可视化界面 |
| **与生产一致** | ✅ 完全一致 | ⚠️ 需要手动同步 |
| **启动速度** | ⚠️ 20秒 | ✅ 秒启 |

**结论**：继续用 Docker + Supabase CLI（已优化启动流程和资源占用）

---

## 🆘 常见问题

### Q1: 启动时提示 Docker 未运行？

**A**: 
```bash
# 手动启动 Docker Desktop
open -a Docker

# 等待 10-20 秒后重试
./start.command
```

### Q2: 端口 54321/54322 被占用？

**A**:
```bash
# 查看占用进程
lsof -nP -iTCP:54321 -sTCP:LISTEN

# 停止 Supabase
supabase stop

# 重新启动
supabase start
```

### Q3: 数据丢失了？

**A**: 检查 Docker 容器是否存在：
```bash
docker ps -a | grep supabase

# 如果容器存在（Exited 状态）
supabase start  # 会自动恢复数据

# 如果容器被删除
# 数据丢失，无法恢复（除非有备份）
```

### Q4: 如何备份数据？

**A**:
```bash
# 导出数据库
supabase db dump --local > backup-$(date +%Y%m%d).sql

# 恢复数据
supabase db reset
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres < backup.sql
```

### Q5: Docker 太占资源怎么办？

**A**: 按照 `docs/docker-optimization.md` 降低资源限制：
- CPUs: 4 → 2
- Memory: 8GB → 4GB

---

## 📚 相关文档

- [Docker 优化详细指南](docs/docker-optimization.md)
- [快捷命令和集成](docs/shortcuts.md)
- [项目 README](README.md)

---

## ✅ 总结

### 优化前

```bash
# 1. 手动启动 Docker Desktop
# 2. 等待 Docker 启动
# 3. 执行 supabase start
# 4. 等待 Supabase 启动
# 5. 执行 pnpm dev
# 6. 手动打开浏览器
```

### 优化后

```bash
./start.command
# 或双击文件，自动完成所有步骤
```

**节省时间**：手动 5 步 → 自动 1 步  
**资源优化**：2.5 GB → 1.5 GB（配置后）  
**数据安全**：自动保留，下次启动恢复

---

**最后提醒**：
- 不要删除 Docker 容器（否则数据丢失）
- 定期备份数据库（`supabase db dump`）
- 长时间不用可以 `supabase stop`（数据保留）

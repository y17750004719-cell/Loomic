# Docker Desktop 优化配置指南

## 降低资源占用

### 1. 打开 Docker Desktop 设置
```
Docker Desktop 菜单栏图标 → Preferences → Resources
```

### 2. 推荐配置（开发环境）

| 项目 | 默认值 | 推荐值 | 说明 |
|------|--------|--------|------|
| **CPUs** | 4-6 | **2** | Supabase 只需 1-2 核 |
| **Memory** | 8 GB | **4 GB** | 降低内存占用 |
| **Swap** | 1 GB | **1 GB** | 保持默认 |
| **Disk image size** | 64 GB | **32 GB** | 足够本地开发 |

### 3. 虚拟化框架（macOS）

```
Settings → General → Choose file sharing implementation
```

推荐：**VirtioFS**（更快，资源占用更低）

---

## 自动启动优化

### 方法 1：取消 Docker Desktop 开机自动启动

```
Settings → General → 取消勾选 "Start Docker Desktop when you sign in to your computer"
```

**好处**：不用时不占资源  
**坏处**：需要手动启动（但 start.command 已自动化）

### 方法 2：仅在需要时启动 Supabase

```bash
# 早上开始工作
./start.command        # 自动启动 Docker + Supabase + Loomic

# 晚上下班
./stop.command         # 停止 Supabase（数据保留）
```

**Docker Desktop 可以一直开着**（资源占用小）

---

## 监控资源占用

### 查看 Docker 容器资源使用

```bash
docker stats
```

输出示例：
```
CONTAINER ID   NAME              CPU %   MEM USAGE / LIMIT   MEM %
a1b2c3d4e5f6   supabase_db       0.5%    120MiB / 4GiB       3%
b2c3d4e5f6a7   supabase_api      0.2%    80MiB / 4GiB        2%
```

### 查看系统总体资源

```bash
# 打开活动监视器
open -a "Activity Monitor"

# 或命令行
top -o mem
```

---

## 清理 Docker 占用空间

### 查看占用

```bash
docker system df
```

### 清理未使用的容器和镜像

```bash
# 清理停止的容器、未使用的网络、悬空镜像
docker system prune

# 深度清理（包括未使用的镜像）
docker system prune -a

# 清理 Volume（⚠️ 会删除 Supabase 数据！）
# docker volume prune  # 慎用！
```

---

## 最佳实践

### 日常开发流程

```bash
# 早上（自动启动所有服务）
./start.command

# 工作中（根据需要重启）
./stop.command
./start.command

# 晚上（停止数据库，保留数据）
./stop.command
```

### 长时间不用（> 1 周）

```bash
# 完全停止并释放资源
supabase stop
docker system prune

# 需要时恢复
./start.command  # 数据仍在
```

### 切换项目

```bash
# 在另一个 Loomic 项目
cd /path/to/another-loomic-project
supabase start  # 会启动独立的数据库实例
```

---

## 性能对比

| 场景 | 内存占用 | CPU 占用 | 启动时间 |
|------|----------|----------|----------|
| **Docker Desktop 默认设置** | ~2.5 GB | 5-10% | ~30 秒 |
| **优化后设置（4GB 内存限制）** | ~1.5 GB | 2-5% | ~20 秒 |
| **Docker Desktop + Supabase 运行中** | ~2 GB | 3-8% | - |
| **仅 Docker Desktop（空闲）** | ~500 MB | 1-2% | - |

---

## 常见问题

### Q1: Docker Desktop 能关闭吗？
**A**: 可以。关闭后 Supabase 数据保留在 Docker Volume 中，下次启动 Docker 后数据恢复。

### Q2: 不想每次都等 Docker 启动怎么办？
**A**: Docker Desktop 保持运行（占用小），只启停 Supabase：
```bash
supabase start  # 启动数据库（5秒）
supabase stop   # 停止数据库（2秒）
```

### Q3: 多个项目共享一个 Supabase 可以吗？
**A**: 不推荐。每个项目应该有独立的 `supabase start`，避免数据冲突。

### Q4: 如何备份数据？
**A**: 
```bash
# 导出数据
supabase db dump --local > backup.sql

# 恢复数据
supabase db reset
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres < backup.sql
```

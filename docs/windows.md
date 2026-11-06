# Windows 使用与排查

需要 Node.js 22+ 和 pnpm 10.26.2。PowerShell 使用 `.cmd` 入口可以避开 `pnpm.ps1` 的执行策略限制，无需修改全局策略：

```powershell
pnpm.cmd install --frozen-lockfile
Copy-Item .env.example .env.local
# 编辑 .env.local 填写 Provider 配置
pnpm.cmd health
```

双击 `start.bat` 启动，或在有控制台的终端运行 `pnpm.cmd dev`。使用 Ctrl+C 或 `stop.bat` 停止。开发模式使用 `node --watch`，不适合作为无控制台的计划任务直接运行。

## 迁移与备份

旧 JSON 数据需要先停止 API 和全部 Worker，再执行：

```powershell
pnpm.cmd migrate:sqlite
pnpm.cmd verify:sqlite
pnpm.cmd backup:data
# pnpm.cmd restore:data "E:\backups\<备份目录>"
```

维护脚本检查 API 端口、dev runner PID 和 Windows 进程列表；无法查询进程时会拒绝操作。相对路径启动的 `src/server.ts` / `src/worker.ts` 无法从 CIM 获知工作目录，也会保守拒绝，错误信息包含需检查的 PID。不要在服务仍运行时绕过检查或删除锁。

迁移自动备份原始数据，并修正历史图片中 PNG/JPEG 等 MIME 声明错误，原始图片字节不变。运行时上传和保存仍会拒绝类型不符的图片。迁移失败保留备份和恢复标记，可修正原因后重试；不要删库重建。详情见 [SQLite 存储说明](architecture/sqlite-storage.md)。

手工备份必须先停服务再复制整个数据目录，包括仍存在的 `loomic.db-wal` / `loomic.db-shm`；外置的 `LOOMIC_STORAGE_ROOT` 也需一并备份。运行中仅复制数据库文件或分别复制 WAL 文件均不能保证一致性。

## 原生模块与网络

当前锁文件使用 `better-sqlite3@13.0.3`。该包包含 Windows x64/arm64 原生模块，声明 `gypfile: false`，没有安装阶段的编译脚本。报告中的 node-gyp 失败不能仅据此归因到当前包；若仍出现，先确认报错的具体依赖、版本、CPU 架构和锁文件。默认正常安装，不把 `--ignore-scripts` 作为通用方案（它也会跳过其他依赖的构建）。

`pnpm.cmd health` 会在内存中实际建表、插入和查询，检查 SQLite 原生模块，然后只读检查已有数据库。仓库 CI 增加 Windows Node.js 22/24 的安装、健康检查、类型检查与服务端测试；本地 macOS 测试不代表 Windows 实机已经验证通过。

Git 凭据与代理/TUN 故障需在 Windows 本机排查：在正常用户终端配置 Git Credential Manager，检查代理节点和 DNS。应用不会修改系统凭据、执行策略或代理设置。

## 对应问题处理

| 原报告条目 | 代码处理或操作 |
| --- | --- |
| 1、4 启动脚本 | `start.bat` 使用 `call pnpm.cmd`；主进程与多个 Worker 均通过 Node spawn 启动，移除多 Worker 的 POSIX 命令语法。 |
| 2、3 PowerShell / 控制台 | 使用 `pnpm.cmd` 和有控制台的启动方式。 |
| 5 路径 | 上传、回收站、迁移和备份统一使用跨平台目录边界检查，支持盘符和 UNC，保留越界拦截。 |
| 6、7、8 存储 / 锁 / 初始化 | SQLite 与此前写入优化缓解全量 JSON 写入；初始化错误保留原因并写日志。旧数据先迁移，锁问题先确认所有写入者已退出。 |
| 9 维护脚本 | Windows 使用端口、PID 和 CIM 检查；Linux 使用 `/proc`，macOS 使用 `lsof`。 |
| 10 原生安装 | 保持当前包，增加实际 SQLite 冒烟检查；修正上文安装建议。 |
| 11 历史 MIME | 仅迁移修正白名单内的真实类型，覆盖检查点。 |
| 12 测试 EBUSY | 测试删除临时数据库前显式关闭连接；崩溃恢复测试不再使用 Windows 不支持的 SIGSTOP。 |
| 13 CORS | 配置为本地来源时，允许同协议、同端口的 localhost、127.0.0.1、[::1]；外部来源仍严格匹配。 |
| 14、15 凭据 / 网络 | 系统环境按上文排查；失败诊断增加 `network`、`provider_5xx`、`timeout`、`aborted`，其余保留 `run_failed`。 |
| 16 日志 | 原有 pipeline 日志与结构化日志共用每日文件，支持 `LOOMIC_LOG_FILE`；写盘失败不影响请求处理。 |

默认日志在 `apps/server/logs/pipeline-YYYY-MM-DD.log`；指定 `LOOMIC_LOG_FILE` 后需自行轮转。失败事件的分类位于 `error.details.errorCode`，持久化分类位于 `agent_runs.error_code`；主动取消仍使用 `run.canceled` / `run_canceled`。分享日志前检查其中的本地路径、用户内容和供应商诊断信息。

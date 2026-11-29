# Windows 使用与排查

需要 Node.js 22+ 和 pnpm 10.26.2。PowerShell 使用 `.cmd` 入口可以避开 `pnpm.ps1` 的执行策略限制，无需修改全局策略：

```powershell
pnpm.cmd install --frozen-lockfile
Copy-Item .env.example .env.local
# 编辑 .env.local 填写 Provider 配置
pnpm.cmd health
```

双击 `start.bat` 启动，或在有控制台的终端运行 `pnpm.cmd dev`。使用 Ctrl+C 或 `stop.bat` 停止。开发模式使用 `node --watch`，不适合作为无控制台的计划任务直接运行。

## 校验与备份

先停止 API 和全部 Worker，再执行：

```powershell
pnpm.cmd verify:sqlite
pnpm.cmd backup:data
# pnpm.cmd restore:data "E:\backups\<备份目录>"
```

维护脚本检查 API 端口、dev runner PID 和 Windows 进程列表；无法查询进程时会拒绝操作。相对路径启动的 `src/server.ts` / `src/worker.ts` 无法从 CIM 获知工作目录，也会保守拒绝，错误信息包含需检查的 PID。不要在服务仍运行时绕过检查或删除锁。

恢复步骤见 [SQLite 存储说明](architecture/sqlite-storage.md)。

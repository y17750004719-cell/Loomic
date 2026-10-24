# 资产清理策略

生效日期：2026-10-24。本地已实施并验证，未部署生产。

## 用户驱动的资产生命周期

- 保留项目：项目拥有的资产不因闲置或缺少引用而清理。对没有 `project_id` 的画布文件，通过工作区/画布路径识别归属。
- 删除项目：现有删除操作先设置 `archived_at`，随后同步调用 `deleteUnusedAssetsForProject()`，清理整个项目的无外部引用文件。
- 引用保护：所有聊天的正文、内容块、工具活动，其他项目的画布和恢复文件，以及其他保留项目拥有的资产均受保护。被删除项目自身的聊天也保留引用保护。
- Worker：启动和每 24 小时清理逻辑均已移除，不存在启用开关；启动日志为 `worker_auto_cleanup_disabled`。图片/视频任务的轮询与执行不受影响。

资产归档清理先完整分页读取候选项，再删除物理文件，最后删除元数据。查询失败不启动删除，文件删除失败保留元数据。归档后的清理失败不撤销归档，并记录结果。

“保留项目”指 `projects.archived_at IS NULL`，不取决于最后访问时间。该保证适用于拥有项目关系或可识别画布路径的资产；已经丢失全部归属和引用信息的文件无法推断原项目。

## 手动维护入口

`POST /api/admin/cleanup-storage` 只用于明确发起的维护，不在前端普通流程中自动调用。

### 权限与配置

当前应用是本地单用户模式，普通认证会自动返回本地用户，不能作为管理员权限校验。接口要求通过应用认证，同时持有独立的服务端维护令牌：

1. 在 `.env.local` 设置足够随机的 `LOOMIC_ADMIN_CLEANUP_TOKEN`（例如用 `openssl rand -hex 32` 生成）。
2. 重启 API 进程以加载环境变量。
3. 操作者从安全渠道取得同一个令牌，以 `X-Loomic-Admin-Token` 请求头提交。不要将其设为 `NEXT_PUBLIC_*`、写入前端代码、日志或仓库。

未配置时返回 **503**；认证失败返回 **401**；令牌缺失或错误返回 **403**；数据库查询失败返回 **500**，响应不暴露内部错误。

本次没有向实际 `.env.local` 写入维护令牌，正在运行的 API 因未配置令牌而保持关闭。配置说明位于 `.env.example`。本地验收使用一次性内存令牌，未持久化。

```bash
# API 默认端口是 3001。环境变量中的令牌由操作者安全提供。
curl --fail-with-body -X POST http://localhost:3001/api/admin/cleanup-storage \
  -H "X-Loomic-Admin-Token: $LOOMIC_ADMIN_CLEANUP_TOKEN"
```

接口记录 `admin_cleanup_triggered`、`admin_cleanup_completed` 或 `admin_cleanup_failed`，不记录维护令牌。

### 维护范围与时间规则

复用 `cleanupOrphanedCanvasFiles()` 和服务端专用 RPC `cleanup_orphaned_canvas_assets()`：

1. 扫描 `asset_objects` 中 `project-assets` 桶的记录，检查资产 UUID 和路径引用。
2. 所有画布、恢复文件和聊天引用，以及保留项目的所有已关联资产均受保护；已有 `orphaned_at` 标记会撤销。
3. 只有无保护关系的 `canvas-files` 文件可进入维护清理：创建超过 30 天后标记，标记再超过 7 天才返回删除候选。
4. 完整读取所有候选分页后，按已配置后端删除本地文件或 Supabase Storage 文件，并删除元数据。

**30 天和 7 天只用于显式手动维护的延迟保护；没有任何自动计时删除。** 新标记不会在同次请求中立即删除，之后必须再次手动调用才会处理到期候选。

成功响应包含 `success`、`markedForDeletion`、`deleted`、`failed` 和 `duration`（毫秒）。兼容字段 `markedForDeletion` 表示**本次返回的到期删除候选数**，不是本次新设标记数；`failed` 表示候选数减去成功删除数。单个文件失败会继续后续处理，200 表示扫描完成，不代表所有文件均删除成功。

此入口不会遍历整个物理目录或 Storage 桶，**不能发现完全没有元数据的任意遗留文件**。项目归档清理能处理画布中留有 OSS 路径的无元数据文件；除此以外的文件盘点不属于本次范围。

## 验证与关键代码

- `apps/server/src/worker.ts`：无清理导入、启动调用或清理定时器。
- `apps/server/src/http/admin-cleanup.ts`、`apps/server/src/app.ts`：维护入口与注册。
- `apps/server/src/features/canvas/canvas-file-cleanup.ts`：手动候选分页及共享物理删除。
- `apps/server/src/features/canvas/canvas-asset-cleanup.ts`：项目归档候选分页。
- `supabase/migrations/20261024000002_user_driven_asset_cleanup.sql`：增量增加保留项目保护，维护 RPC 只允许 `service_role`。
- `supabase/tests/asset_cleanup.sql`：回滚式 SQL 断言，包含 500 天资产保护、聊天、跨项目、延迟及权限。
- HTTP 与文件清理单元测试覆盖令牌、失败隔离、分页及内部错误不泄露；真实集成测试覆盖本地文件及 Storage。

## 边界

- 没有失败重试队列、回收站或恢复功能。按用户要求，本次不备份。
- 物理删除不可撤销；引用查询与物理删除之间仍有并发新增引用的竞争窗口，沿用现有 `shortcut:` 说明。
- 手动维护仍保护所有画布引用，包括归档项目画布，不能替代归档清理的所有失败重试。
- 保留项目不再随时间释放存储，空间会随用户保留的资产增长。
- 未增加前端维护按钮、角色系统或物理全盘扫描。未提交、推送、合并或部署。

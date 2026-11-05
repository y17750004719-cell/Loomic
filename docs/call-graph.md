# 媒体、Agent 与 Skills 调用边界

## 普通业务写入

`local-client.ts` 是组合入口：将媒体策略注入通用数据库，再把数据库交给查询、操作和文件存储适配器。`database/file-store.ts`、`query.ts`、`storage.ts` 不再导入 `features/*`；文件 I/O 和 URL helper 位于 `storage/local-assets.ts`。

```mermaid
flowchart TD
  Entry[HTTP / Worker / Agent Store] --> Client[local-client 装配]
  Client --> Query[Repository / FileQuery]
  Query --> Lock[FileDatabase 获取跨进程写锁]
  Lock --> Recovery[重放未完成的文件提交]
  Recovery --> Operation[运行原有业务操作及校验]
  Operation --> Policy[调用注入的 beforeCommit 策略]
  Policy --> Media[MediaPersistenceService.prepare]
  Media --> Changed[变化行：画布文件修剪 / 图片外置化]
  Changed --> References[只替换变化文档的引用]
  References --> Commit[同一 SQLite 事务提交业务和引用]
```

策略接收事务内的变化集合和懒加载接口，不持有 HTTP、WebSocket 或 Agent runtime。新增素材会另外查询可能包含它的来源行，补齐较早到达的 URL 引用。未变化文档的引用 ID、时间和共享素材保护规则保留。

包含文件移动时，提交改为：保存 `file_commits` 持久化意图 → 完成文件移动 → 在 SQLite 中一起应用业务/引用变化并删除意图。进程中断后，`recover()` 按意图继续；它不依赖媒体服务重新推导业务状态。

**没有采用“先提交业务，随后再同步引用”的调用顺序。** 同步失败会阻止整个元数据事务提交，避免并发清理读到已写入但尚未受引用保护的素材。内容寻址图片可能先写到磁盘；事务失败可能留下可复用、未登记的文件，由现有维护扫描处理，不会提交半份业务元数据。

API 在监听前、Worker 在领取任务前调用 `synchronizeAll()`。显式维护/清理继续允许全量重建。迁移属于组合入口，仍可协调数据库、媒体服务和 Checkpointer；旧 JSON 工具不属于运行时数据库底层。

## Agent 媒体任务

```mermaid
flowchart LR
  App[app.ts 装配] --> Factory[MediaTaskAdapterFactory]
  Factory --> Run[每次运行的媒体闭包及 AbortSignal]
  Runtime[Agent runtime] --> Run
  Run --> Jobs[现有 JobService / Worker 队列]
  Run --> Upload[图片下载 / UploadService]
  Run --> Canvas[视频结果写入画布]
  Canvas --> Callback[onCanvasSync 回调]
  Callback --> WS[app.ts 映射 canvas.sync 事件]
```

runtime 保留运行生命周期、流式输出和上下文管理；不再导入任务下载、上传、画布写入或连接管理器。工具注入接口保持不变。

图片维持 60 秒后返回 pending、后台任务继续运行；视频维持 10 分钟等待上限及任务重试状态判断。取消立即终止轮询、下载和重试等待；不替用户取消独立 Worker 任务。下载已有结果最多尝试 3 次，间隔 1、2 秒；不会重新提交生成任务。视频写画布失败仍返回生成结果。

## Skills 与前端

`HTTP skills / marketplace install → SkillService → 现有导入/市场下载服务 → 一次数据库事务保存 skill + skill_files + workspace_skills`。路由只负责鉴权、Zod 请求/响应校验、HTTP 状态和错误映射。slug 在写锁内去重，所有者与系统技能保护也在服务中执行。

技能内容和关联文件原本就是 SQLite 记录，本次继续在同一事务中保存；没有增加计划示例中的物理 `.ts` 文件副本。

画布的 `getCanvasImageItems` 与 `convertSelectedElements` 迁入 `apps/web/src/lib/canvas-transform.ts`，组件和保存 Hook 共同调用。沿用现有 `lib` 目录，不增加平行的 utils 层；上传、恢复、重试和共享状态仍由原 Hook 管理。

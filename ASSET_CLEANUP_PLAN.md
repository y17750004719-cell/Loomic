> **架构更新（2026-10-24）**：当前采用用户驱动清理。Worker 的启动及定时清理均已移除；保留项目的全部已关联资产不因时间或未引用而被清理。项目归档清理继续生效。手动维护入口为 `POST /api/admin/cleanup-storage`，必须配置并提供独立维护令牌，默认关闭。最新验收见 [USER_DRIVEN_CLEANUP_PLAN.md](USER_DRIVEN_CLEANUP_PLAN.md)，操作方式见 [资产清理策略](docs/architecture/asset-cleanup-strategy.md)。

# 资产清理优化方案与实施记录

**方案**：方案 A — 归档项目时立即清理孤立资产

**日期**：2026-10-24

**状态**：本地实施与验收完成；未部署生产

**优先级**：高，修复聊天引用资产被误清理的问题

## 1. 本次目标

修复定时资产清理对聊天引用的保护；归档项目后立即清理真正孤立的资产，保留聊天、其他画布和其他活跃项目使用的资产。兼容本地文件及 Supabase Storage，完成数据库增量迁移、回归测试和本地真实文件验证。

目标已在 Codex 中建立，验收以本记录和实际代码为准。

原方案中的表结构、逐画布清理示例、数据库重置及回滚命令已由本记录更正，后续请使用实际迁移文件与下述操作流程。

## 2. 问题与实际架构

原定时清理只检查画布引用，可能删除聊天仍在使用的文件；归档项目则只更新 `archived_at`，没有立即清理孤立文件。

实施时确认：

- 实际消息表是 `chat_messages`，引用可能出现在 `content`、`content_blocks`、`tool_activities`，不存在原方案假设的 `messages.source_assets`。
- 画布引用可能出现在 `canvases.content` 和 `recovered_files` 中，需同时识别资产 UUID 和文件路径。
- 部分画布文件只有 `oss://project-assets/...` 路径，没有对应的 `asset_objects` 记录。
- 文件后端由服务器配置选择本地目录或 Supabase Storage。

## 3. 最终清理规则

### 项目归档

1. 使用用户权限确认项目存在并完成归档。
2. 使用服务端权限查询整个已归档项目的候选文件，包含项目拥有的资产、画布引用资产及没有元数据的 OSS 画布文件。
3. 统一检查引用：排除该项目的所有画布，但保护所有聊天、其他项目画布及恢复文件；其他活跃项目拥有的资产也保留。
4. 按路径排序并分页读取全部候选项，避免 API 的 1000 行返回限制；全部查询成功后才开始删除，防止删除动作改变后续分页。
5. 先删除物理文件，成功后再删除元数据。文件删除失败时保留元数据，记录失败并继续后续资产。
6. 记录 `deleted`、`skipped`、`failed` 和 `duration`；清理失败不撤销已经成功的项目归档。

同一归档项目中多个画布互相引用的文件不会因此永久保留。归档项目自身的聊天引用仍然受到保护。

### 手动维护（替代定时清理）

- 与项目归档复用相同的画布、恢复文件、聊天引用检查。
- 保持默认 30 天宽限期及标记后 7 天延迟删除。
- 已标记但重新发现引用的资产会撤销孤立标记。
- 所有保留项目拥有的资产，以及按工作区/画布路径关联的资产，即使没有画布引用也不会标记或删除；已有标记会撤销。
- Worker 不再启动清理或设置清理定时器，没有重新启用调度的配置开关。
- 手动维护必须显式调用管理员接口并提供 `LOOMIC_ADMIN_CLEANUP_TOKEN` 对应的 `X-Loomic-Admin-Token`。普通本地认证不授予此权限。

### 安全与性能

- 引用检查失败时不删除文件；任一分页查询失败时本次删除不启动。
- 清理 RPC 仅允许 `service_role` 调用，函数固定 `search_path`。
- 删除入口拒绝非 `project-assets` 桶及包含越界、绝对路径等异常路径。
- 引用匹配转义正则特殊字符；采用合并模式扫描引用文档，避免对每个候选文件重复全表扫描。

## 4. 实施文件

| 文件 | 用途 |
|------|------|
| `supabase/migrations/20261024000001_fix_asset_cleanup_check_messages.sql` | 共享引用检查、定时清理修复、归档候选 RPC 与权限 |
| `supabase/migrations/20261024000002_user_driven_asset_cleanup.sql` | 手动维护保护保留项目资产；增量迁移，保留第一版历史 |
| `apps/server/src/worker.ts` | 移除启动/定时清理，记录用户驱动策略 |
| `apps/server/src/http/admin-cleanup.ts` | 独立维护令牌保护的手动清理入口 |
| `apps/server/src/features/canvas/canvas-asset-cleanup.ts` | 项目级候选分页、引用保护与清理统计 |
| `apps/server/src/features/canvas/canvas-file-cleanup.ts` | 复用本地及 Storage 删除，先文件后元数据 |
| `apps/server/src/features/projects/project-service.ts` | 归档成功后调用清理并记录结果 |
| `apps/server/src/app.ts` | 注入管理员客户端 |
| `packages/shared/src/supabase/database.ts` | 补充 RPC 类型 |
| `apps/server/src/features/canvas/canvas-asset-cleanup.test.ts` | 删除失败、查询失败、路径安全、分页等回归测试 |
| `apps/server/src/features/canvas/canvas-asset-cleanup.integration.test.ts` | 本地文件、真实 Storage 和性能验证 |
| `supabase/tests/asset_cleanup.sql` | 引用保护、宽限期、权限与特殊路径断言，执行后回滚 |
| `apps/server/src/features/projects/project-service.test.ts` | 归档成功和失败路径测试 |
| `apps/server/src/ws/local-agent.integration.test.ts` | 更新服务创建参数 |

未增加依赖、后台队列或无关重构；后续用户驱动调整只增加一个必要的服务端维护令牌配置。

## 5. 执行与验收

### 准备及迁移

- [x] 阅读计划并核对实际表结构、调用方和存储后端。
- [x] 修改数据库前完成完整 custom-format `pg_dump`，并验证备份目录清单。
- [x] 确认本地 Supabase、数据库和服务器可用。
- [x] 通过 `supabase migration up --local` 应用增量迁移；性能优化后的函数定义在单事务中重新应用。
- [x] 确认本地迁移版本为 `20261024000001`。
- [x] 服务通过现有 watcher 自动重载；`http://localhost:3001/api/health` 返回正常。
- [ ] 手动停启服务：未执行，当前使用增量迁移及自动重载。
- [ ] 通知团队：未执行，未收到发送消息的授权。

数据库检查结果：实施前后真实资产均为 **257 条**，孤立标记均为 **0 条**；当前有 **29 条资产**被聊天通过 UUID 引用。没有对现有业务项目执行批量归档或物理删除。

### 功能验收

- [x] 孤立图片及只有路径、没有元数据的画布文件被删除。
- [x] 聊天文本、内容块、工具活动引用的图片保留。
- [x] 跨项目画布及恢复文件引用的图片保留。
- [x] 其他活跃项目拥有的资产保留。
- [x] 同一归档项目多个画布的引用不阻止清理。
- [x] 活跃项目不会返回立即清理候选项。
- [x] 定时清理的孤立标记、撤销标记、30 天宽限期及 7 天删除延迟通过 SQL 断言。
- [x] Storage 删除失败保留元数据；查询失败不删除；归档失败不调用清理。
- [x] 分页测试覆盖服务端返回上限小于请求页大小以及后续分页失败的情况。
- [x] 删除及汇总日志包含结果与耗时；预期失败路径的测试会产生错误日志。

### 验证结果

| 验证 | 结果 |
|------|------|
| 共享包构建 | 通过 |
| 服务端 TypeScript 检查 | 通过 |
| 服务端完整测试 | 387 通过，7 个默认集成测试跳过 |
| 共享包测试 | 97 通过 |
| workspace 包测试 | 35 通过 |
| SQL 回归断言 | 通过；测试数据全部回滚 |
| 显式启用的真实清理集成测试 | 3 通过，本地文件和 Supabase Storage 均验证 |
| 100 个画布 / 500 个文件 | 最终版本实测 7475 ms，500 个文件全部清理，低于 30 秒指标 |
| Biome / `git diff --check` | 通过 |

真实集成测试使用新建项目及测试文件，结束后清除测试夹具，不触发外部图片或视频生成服务。

## 6. 备份与复验

早期验收曾生成数据库备份，后按用户要求删除了 `database.dump` 与 `manifest.txt`。当前不保留该备份，本次调整也没有创建备份。`tmp/asset-cleanup-backup/` 仅剩早期测试日志，不是可恢复的数据备份。

本地复验命令（在仓库根目录执行）：

```bash
pnpm --filter @loomic/server typecheck
pnpm --filter @loomic/server test

docker exec -i supabase_db_loomic psql -U postgres -d postgres -v ON_ERROR_STOP=1 < supabase/tests/asset_cleanup.sql

LOOMIC_TEST_ASSET_CLEANUP=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run --root apps/server src/features/canvas/canvas-asset-cleanup.integration.test.ts
```

早期测试日志仍在上述目录。本次用户驱动调整的日志为 `tmp/user-driven-server-tests.log` 与 `tmp/user-driven-integration-tests.log`。

## 7. 回退与恢复

发现异常时先停止相关清理调用并保留日志。清空 `LOOMIC_ADMIN_CLEANUP_TOKEN` 并重启 API 即可禁用手动维护；必要时撤回 `project-service.ts` 中归档后的清理调用，同时保留聊天引用保护修复。

数据库函数应通过新的前向迁移修正；不要回退到只检查画布、不检查聊天的旧函数。不要执行原方案中的 `supabase db reset`，也不要将 SQL 备份内容当成数据库连接 URL。

**用户已要求不保留备份。物理文件删除不可撤销；本记录不提供已删除旧数据的恢复途径。不要通过恢复自动清理来回退本次策略。**

## 8. 已知边界与未执行事项

- 引用检查与文件删除之间没有跨数据库和文件存储的原子事务；并发新增引用仍有竞争窗口，代码已用 `shortcut:` 注明。要求并发分享绝对原子性时，需要所有引用写入方共同使用写入屏障。
- 清理同步完成后归档请求才返回；500 文件在本地满足耗时指标，未验证远端大规模项目的延迟。
- 没有加入失败重试队列；失败会记录日志，已归档项目的无元数据文件不会自动重试。手动维护仍保护所有画布引用，不能视为所有归档失败文件的通用重试机制。
- 未部署生产、未提交或推送 Git、未测试外部生成服务；定时调度已移除，无需等待 24 小时周期。
- 7 个默认跳过测试没有全部开启；本次单独开启并通过的是 3 个资产清理真实集成测试。
- 未扫描或批量清理历史已归档业务项目，也未执行额外的磁盘清理。

**文档版本**：1.2

**最后更新**：2026-10-24

## 9. 后续数据重置（2026-10-24）

按用户明确要求，旧项目、画布、聊天、运行记录、资产、任务队列和 Agent 持久化状态已清空，本地与 Supabase Storage 的项目资产文件一并删除。保留数据库结构、迁移、身份、工作区、模型配置和已安装技能。本次不做备份；第 6 节提及的临时 `database.dump` 与 `manifest.txt` 也已删除，不再可用于恢复。第 5 节资产数量是重置前的实施验收记录。

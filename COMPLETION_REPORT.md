# 本地单用户模式完成报告

后续端到端验收见 [TEST_REPORT.md](./TEST_REPORT.md)。该轮新增 2 项图片面板回归测试，并修复关闭面板后丢弃已生成图片的问题。当前默认 Agent 的真实文案请求也受到供应商工具权限限制，以新报告的实测结果为准。

日期：2026-10-18。本地实施与验证完成。视频、受限的真实 Agent 工具调用、供应商余额三项外部验证，经用户明确要求跳过。

## 交付内容

HTTP 与 WebSocket 使用固定本地身份，启动监听前初始化唯一用户和工作区。前端直接进入 Home，删除登录、注册、回调、退出和旧认证配置。保留现有内部 viewer 接口，减少对 Canvas、Skills 和 Agent 调用方的改动。浏览器无需 Supabase 凭据，数据经服务端访问。

用户 UUID：`00000000-0000-0000-0000-000000000001`。工作区 UUID：`00000000-0000-0000-0000-000000000002`。显示名：`Local User`。

迁移清理支付、订阅、内部积分、成员关系、Brand Kit、数据库首页示例相关表、函数和字段，移除应用对 Auth 用户的外键。历史消息兼容类型和 Supabase 管理的 Auth 表保留，应用不再使用它们。

额外修复：生成占位框创建/选中不同步、同类生成面板切换关闭新面板、本地图片被外部代理拒绝、设置页缺少 Suspense、本地媒体依赖旧认证变量，以及服务关闭时事件缓存定时器未清理。

## 数据与文件

- 完整备份：`/Users/noplan02/.loomic/backups/before-local-mode-20261018.dump`，1,195,786,188 字节，权限 600。
- 备份已完整恢复到临时数据库并成功执行迁移演练；验证后已删除演练库，备份保留。
- `supabase/migrations/20261018000003_cleanup_local_mode.sql` 已应用到真实本地数据库，重复执行成功并登记迁移版本。
- `supabase/tests/local_mode.sql` 通过：唯一身份、统一工作区、停用表清理、无 Auth 外键、服务端初始化和旧浏览器角色拒绝访问。
- 存储迁移：`copied=0, existing=205`。205 个源对象与本地文件逐字节一致，未删除源对象。
- 文件根目录：`/Users/noplan02/.loomic/storage`。

演练库与实际库逐行比较，以下原有记录内容一致（排除 `updated_at`，新增测试记录另计）：

| 原有数据 | 数量 | 结果 |
| --- | ---: | --- |
| 项目 | 17 | 全部保留 |
| 画布 | 17 | 全部保留 |
| 聊天会话 | 17 | 全部保留 |
| 聊天消息 | 79 | 全部保留 |
| 后台任务 | 24 | 全部保留 |
| 文件对象记录 | 26 | 全部保留 |

保留一个新建的 `Local mode verification` 项目，包含图形、文字、生成的小猫和粘贴测试图片。临时自定义技能已清理；原有模型偏好和技能开关已恢复。

## 检查结果

| 检查 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile` | 通过 |
| `pnpm typecheck` | 5 个包通过 |
| `pnpm build` | 5 个包通过，Web 静态导出成功 |
| 工作区 Node 测试 | 35 通过 |
| Shared 测试 | 30 通过 |
| Server 默认测试 | 250 通过，4 个集成项默认按环境开关跳过 |
| Web 测试 | 147 通过 |
| 单独启用上述真实本地集成项 | 4 通过 |
| 本次修复文件 Biome | 通过 |
| `git diff --check` | 通过 |

共 462 项默认检查通过，另有 4 项真实本地集成测试通过。集成覆盖无 token HTTP/WS、真实项目创建及画布保存、本地图片读取、设置与技能查询、数据库权限，以及使用固定测试模型的真实 DeepAgent/PostgreSQL 消息和检查点链路。

复运行集成检查：

```sh
cd apps/server
LOOMIC_TEST_LOCAL_AGENT=1 LOOMIC_TEST_LOCAL_E2E=1 \
LOOMIC_TEST_LOCAL_DB=1 LOOMIC_TEST_CHECKPOINT=1 \
node --env-file=../../.env.local ./node_modules/vitest/vitest.mjs run \
  src/features/canvas/canvas-service.integration.test.ts \
  src/features/canvas/canvas-storage-rls.test.ts \
  src/ws/local-agent.integration.test.ts \
  src/agent/persistence/supabase-checkpointer.integration.test.ts
```

## 浏览器验证

已验证根路径进入 Home、列表和缩略图、新建/重命名项目、Canvas 工具栏、矩形/椭圆/直线/文字、保存刷新、Skills 搜索/开关/自定义规则、Local User 和模型偏好保存。登录、注册、回调、定价与 Brand Kit 页面均返回 404。

真实 `a cute cat` 由现有图片 Provider 生成，插入画布并保存到本地。粘贴 PNG 同样保存并在刷新后恢复；两份画布文件 URL 均返回 200。普通 Agent 请求“帮我生成一个产品海报的文案”已返回中文文案，聊天记录刷新后可恢复。

系统文件选择器被自动化浏览器的 `showOpenFilePicker` 拦截，因此没有将该对话框的自动操作记为通过；图片上传 API 和画布粘贴链路均已实测。

## 性能采样

本机静态生产预览，已热缓存的一次采样。浏览器计时包含自动化开销，结束条件为项目可见或画布/工具栏可用，不包含全部图片解码，也不是冷启动或长期压测。

| 项目 | 结果 |
| --- | ---: |
| Home 项目可见 | 293 ms |
| Canvas 工具可交互 | 349 ms |
| 97,473 字节 PNG 上传 HTTP 往返 | 102 ms，201 |
| Home HTML HTTP 往返 | 7 ms |
| Canvas HTML HTTP 往返 | 1 ms |
| API RSS | 约 56 MiB |
| Worker RSS | 约 32 MiB |
| 静态预览 Python RSS | 约 5 MiB |

生产 Web 为静态导出，没有 Next Node 服务进程；静态服务器内存不代表 Next 开发进程或浏览器内存。

## 用户批准跳过的外部验证

1. 视频 Provider 凭据未配置，未生成真实视频。已验证空模型列表、明确提示和禁用生成。
2. Agent 工具：供应商对 `gpt-6.1-sol` 返回 400，明确表示当前账号/分组不支持 Responses 工具；备用 `gpt-5.4` 返回 502。用户要求跳过外部验证。本地普通聊天、WS 和测试模型链路通过，真实供应商工具能力不记为通过。
3. 余额地址返回 404。用户要求跳过外部验证，界面显示“余额暂不可用”。后续需供应商提供有效地址并配置 `LOOMIC_CHANGE2PRO_BALANCE_URL`。

## 使用与边界

本地 API、Worker 与静态生产预览已运行，入口 `http://localhost:3000`。正常开发可使用 `start.command` 或 `pnpm dev`，Worker 使用 `pnpm dev:worker`。静态导出不支持 `next start`。

此发行版用于受信任本机，API 默认绑定 loopback。备份包含旧数据，应妥善保管。未批量提交或推送工作区原有修改，未使用原计划示例中的共同作者署名。

详细日志位于 `/tmp/loomic-*.log`，临时日志不保证长期保留；本报告和执行清单保存在仓库。

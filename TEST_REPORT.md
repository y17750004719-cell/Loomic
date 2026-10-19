# Loomic 端到端测试报告

测试日期：2026-10-18，中国标准时间（Asia/Shanghai）。22:53 开始，本轮执行计划及任务目标已完成。

结论：计划中的 P0 项全部通过；发现并修复 1 个图片生成结果丢失问题。464 项默认测试及另外 4 项真实本地集成测试通过。外部供应商限制、文件选择器限制和未达到的性能门槛单独列出，不能将本报告理解为所有外部能力和性能指标均已通过。

## 环境与执行方式

- macOS，Darwin 25.5.0；Node 22.22.3；pnpm 11.25.0；Next.js 15.5.14。
- 本地 Supabase Docker，PostgreSQL 17.6，数据库实际名称为 `postgres`。
- 先测试 Next 开发服务，再验证最终静态生产构建。API、Worker 和静态生产预览现运行于本机，入口为 <http://localhost:3000>。
- 使用仓库实际的 pnpm 工具链。健康检查为 `/api/health`，当前身份和工作区为 `/api/viewer`，本地文件根目录为 `/Users/noplan02/.loomic/storage`。
- 保留现有依赖和工作区改动。报告在本地交付，没有创建 Git 提交、推送或向第三方发送通知。

## Step 1–2：备份与迁移

本轮新备份：`/Users/noplan02/.loomic/backups/before-test-execution-20261018T145408Z.dump`。

- 格式：PostgreSQL custom dump；大小 **1,195,816,777 字节**；耗时 **167.250 秒**；文件权限 `600`，备份目录 `700`。
- `pg_dump` 成功退出，`pg_restore --list` 成功读取 895 行目录。本轮未再次进行完整恢复；前一轮备份的完整恢复演练已记录于 `COMPLETION_REPORT.md`。
- 备份完成后复跑 `20261018000003_cleanup_local_mode.sql`，事务成功提交，耗时 **0.112 秒**。
- 12 张停用表均不存在，唯一用户/工作区、无 Auth 外键、service-role 初始化与旧浏览器角色拒绝访问的 SQL 断言通过。此前已清理的表，本轮没有重复计为新增删除。
- 迁移前后对 11 张核心表比较行数和逐行内容汇总校验值，全部一致，比较排除 `updated_at`。

| 本轮迁移前数据 | 数量 | 迁移后 |
| --- | ---: | --- |
| projects / canvases / chat_sessions | 各 18 | 数量与内容一致 |
| chat_messages | 83 | 数量与内容一致 |
| background_jobs | 25 | 数量与内容一致 |
| asset_objects | 38 | 数量与内容一致 |
| assets | 0 | 一致 |
| profiles / workspaces / workspace_settings | 各 1 | 数量与内容一致 |
| workspace_skills | 5 | 数量与内容一致 |

本轮增加 1 个保留的验收项目；最终数据库共 19 个项目、19 个画布和 19 个会话。项目列表展示 12 个未归档项目，其余 7 个保持原归档状态。

## Step 3：安装、构建和测试

| 检查 | 本轮最终结果 |
| --- | --- |
| `pnpm install --frozen-lockfile` | 通过，0.521 秒 |
| `pnpm build --force` | 5 个包通过，19.446 秒，无缓存复用 |
| `pnpm typecheck --force` | 5 个包通过，6.067 秒 |
| 工作区 Node 测试 | 35 通过 |
| Shared 测试 | 30 通过 |
| Server 默认测试 | 250 通过，4 项默认按环境开关跳过 |
| Web 测试 | 149 通过，包含本轮新增的 2 项回归用例 |
| 单独启用上述本地集成测试 | 4 通过，使用真实 PostgreSQL、本地 HTTP/WS 和测试模型 |
| 本轮修复文件 Biome | 通过 |
| `git diff --check` | 通过 |

已执行自动化检查 **468/468 通过**，不包含下文标记为受限或跳过的外部验收项。Web 静态导出磁盘占用约 48.5 MiB（`du` 为 49,668 KiB），不是压缩后的网络传输大小。默认测试的少量警告来自错误场景用例；开发服务还存在 metadataBase 和 smooth-scroll 提示，均未导致编译失败。

## Step 4–5：服务启动

实际重启并验证了 API、Worker 和 Next 开发服务。API 健康检查就绪用时 1.382 秒，Worker 的 `worker_started` 日志就绪用时 0.312 秒。Next 日志显示 Ready in 4.3s，包含首次 Home 编译和成功 HTTP 响应的启动验收总计 9.452 秒。

无 bootstrap 或数据库连接错误。无 token 请求 `/api/health`、`/api/viewer`、`/api/projects`、设置、Skills 和模型列表均返回 200；身份固定为用户 `00000000-0000-0000-0000-000000000001`、工作区 `00000000-0000-0000-0000-000000000002`。根路径在浏览器中进入 `/home`。

## Step 6：功能验收

| 分组 | 结果与证据 |
| --- | --- |
| 6.1 认证和启动 | 通过：无需登录，根路径进入 Home，页面无启动错误 |
| 6.2 项目管理 | 通过：从首页创建、在 Canvas 命名，首页列表和缩略图可见，点击卡片打开该画布；当前版本先创建 Untitled，再编辑名称 |
| 6.3 Canvas 编辑 | 通过：矩形、椭圆、直线、`Hello Loomic`，保存后刷新恢复 |
| 6.4 图片上传 | 部分通过：文件选择器受自动化环境限制；PNG 粘贴、自动上传、拖拽、缩放、保存和刷新通过；独立上传 API 通过 |
| 6.5 AI 图片生成 | 通过：真实生成 `a cute cat playing with yarn`，修复后在关闭生成面板的情况下仍自动插入并保存；当前版本自动插入，没有单独的“插入到 Canvas”步骤。余额外部验证沿用用户批准例外 |
| 6.6 视频 | 未配置提示和禁用提交通过；真实视频按用户此前要求跳过 |
| 6.7 Agent 聊天 | 本地 DeepAgent/WS/PostgreSQL 集成通过，用户消息保存通过；当前默认供应商对真实文案请求返回工具权限 400，沿用用户批准的外部工具验证例外，不记为真实 Agent 应答成功 |
| 6.8 Skills | 通过：5 个已安装技能；搜索 poster 得到 3 项；JSON Image Prompt 禁用后刷新仍禁用，再启用恢复原值 |
| 6.9 Settings | 通过：Local User 可见；默认模型改为 gpt-6-sol 后保存刷新确认，再恢复 gpt-6.1-sol。余额显示暂不可用，不记为有效余额验证 |
| 6.10 删除功能 | 通过：pricing、brand-kit、login、register、auth/callback 均返回 404；侧栏无 Brand Kit/定价入口，浏览器未发现 Brand Kit 或支付相关错误 |

图片传输验证：97,626 字节 PNG 上传返回 201，下载后 SHA-256 一致。浏览器剪贴板重新编码为 111,854 字节 PNG，经解码后的像素 SHA-256 比对一致。拖动和缩放后的图片尺寸曾核验为约 230×230，浮点误差小于 0.001。

保留项目 **端到端验收 2026-10-18**：project `ab1cfabb-eed6-4fde-ae9d-6dd203be73ed`，canvas `2588e563-3b72-456c-b6ce-d36685fc451e`。最终有 6 个有效元素：rectangle、ellipse、line、text、image、image；两份本地画布文件分别为 2,437,732 和 111,854 字节，均返回 200；没有残留的生成中占位框。临时视频占位框已清理，验收布局已整理，原模型偏好和技能开关已恢复。

## 本轮发现并修复的问题

**P1：切换面板导致图片结果丢失。** 在图片生成等待期间取消选中生成框，面板卸载会标记取消；供应商已生成并收取费用，返回结果却被客户端丢弃，画布持续显示 Generating。

修复 `use-image-generator-panel.ts`：面板卸载后继续将成功结果写入当前画布；不关闭用户后来打开的面板；用户已删除占位框时不再插入图片。新增两个回归用例，覆盖关闭面板后的完成和删除占位框后的完成。真实 1K 请求在关闭面板后仍成功回填，刷新后图片保留。

修复覆盖保持 Canvas 页面打开时的面板切换。关闭整个页面或跨画布导航的持久任务恢复未纳入本轮保证。

## Step 7：性能与边界

页面数字为本机同一浏览器会话内的采样，包含自动化调用开销。未清空 HTTP 缓存；Canvas 计时结束条件为工具栏可用，不包含两张图片全部解码，截图另外确认了图片显示。

| 指标 | 实测 | 对计划门槛的判断 |
| --- | ---: | --- |
| 最终生产预览 Home 交互可用 | 638 ms | 当前会话低于 3 秒；严格清缓存首次加载未测 |
| 生产预览刷新后验收项目可见 | 203 ms | 热加载采样 |
| 最终生产预览 Canvas 工具可用 | 169 ms | 热加载低于 5 秒 |
| 开发模式首次 Canvas HTTP 响应 | 9.686 秒 | 超过 5 秒，其中约 9.1 秒为开发编译 |
| 97,626 字节 PNG 上传 | 24 ms，201 | 低于 2 秒 |
| 7 个本地 API，各 3 次采样 | 均不超过 48 ms | 已测接口低于 500 ms |
| 图片提交后的界面等待态 | 758 ms | 界面响应低于 1 秒，不能当作服务器提交确认 |
| 真实图片 HTTP 完成 | 2K：176.861 秒；1K：46.548 秒 | 当前为同步接口，HTTP 返回低于 1 秒的门槛未达到 |
| Agent 首个流事件 | 211 ms | 这是状态事件，不是正文首字；供应商拒绝后无法验证正文首字低于 2 秒 |

RSS 为瞬时采样，未测峰值或长期负载：

- Next 开发主进程约 289.6 MiB，启动器约 20.6 MiB，合计约 310.2 MiB；若按整个前端进程组计算，超过计划的 300 MiB。
- 最终生产预览下 API 约 129.0 MiB、Worker 约 73.0 MiB，均低于 500 MiB。
- 静态预览 Python 约 12.4 MiB；不能用这个数字代表 Next 开发服务或浏览器内存。

## 已批准例外与环境限制

1. 真实视频：没有配置视频 Provider 凭据，用户此前明确要求跳过。
2. 供应商工具能力：本轮默认 Agent 会绑定工具，普通文案请求也被同一个 Responses 工具权限限制拒绝。用户此前已要求跳过这项外部验证；未重试备用模型，不将先前轮次的普通聊天结果当作本轮 Agent 通过。
3. 余额：现有外部地址不可用，沿用用户批准的跳过，不要求用户再次提供凭据。
4. 系统文件选择器：实际尝试后无 filechooser 事件，控制台明确报告 `showOpenFilePicker` 被 `Page.setInterceptFileChooserDialog()` 拦截。上传 API 和粘贴链路通过，系统对话框选择操作未记为通过。

本地 P0 可用性验收通过。真实 Agent 依赖供应商权限修正，外部视频/余额与上述性能门槛仍有边界，不能据此声明所有外部能力已具备上线条件。当前发行版面向受信任本机。

## 复查与证据

- 验收画布：<http://localhost:3000/canvas?id=2588e563-3b72-456c-b6ce-d36685fc451e&session=47a4d3a8-90e0-45a0-ad77-dc2efad00ad0>。
- 截图：`/Users/noplan02/.codex/visualizations/2026/10/18/01a14f39-0bfd-7182-a853-39e44edf9d43/loomic-test-execution.png`。
- 本轮日志与 JSON 证据：`/tmp/loomic-test-execution-20261018/`，包括 database、checks、final-checks、api、browser、generation、removed-routes 和 final-state。临时目录不保证长期保存，验收结论保存在本报告中。

复运行默认检查：

```sh
pnpm install --frozen-lockfile
pnpm build --force
pnpm typecheck --force
pnpm test:workspace
pnpm test:packages --force
git diff --check
```

复运行真实本地集成：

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

运行构建前先停止 Next 开发服务，避免两个进程同时写入 `.next`。

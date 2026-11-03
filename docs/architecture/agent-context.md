# Agent 上下文管理

上下文预算、摘要、超限恢复由服务端的一个中间件统一处理。前端圆环只消费服务端快照，不用累计消耗推算窗口占用。

## 容量与连接

容量绑定实际 `provider/connection:model` 路由。优先采用连接的 `modelContexts[精确模型 ID]`，其次采用官方端点的精确模型目录、官方 SDK profile。兼容网关同名模型不会自动继承官方容量，也不按名称前缀匹配。

可以通过 `PUT /api/provider-settings` 更新连接，或在停服后编辑数据根目录中的 `provider_connections.json`：

```json
{
  "providers": [{
    "connectionId": "deepseek",
    "baseUrl": "https://your-provider.example/v1",
    "modelContexts": {
      "your-exact-model-id": {
        "contextWindow": 256000,
        "maxOutputTokens": 8192,
        "imageTokenCalculation": "fixed"
      }
    }
  }]
}
```

以上是 API 更新体；磁盘文件是连接数组，`modelContexts` 放在对应连接对象内。数字是配置示例，应按所用供应商的实际限制填写。`contextWindow` 表示输入与输出共享窗口，`maxInputTokens` 表示独立输入上限，可以同时配置。`maxOutputTokens` 是输出硬上限；实际每次生成最多预留 8192 tokens，且不超过窗口的 1/8。字段必须是正安全整数。空的 `modelContexts: {}` 清除该连接的覆盖。

已知容量的输入触发阈值取容量的 80% 与“输入上限减去安全余量”的较小值；共享窗口先扣除输出预留。安全余量不超过容量的 10%。因此百万窗口不会默认在 160K 压缩。显式配置 `LOOMIC_AUTO_COMPACT_LIMIT` 时，才额外应用全局上限减 buffer 的运营策略。

容量未知时，采用 `min(LOOMIC_UNKNOWN_CONTEXT_LIMIT, autoCompactLimit - fallbackBuffer)`，默认 120K；这只是触发阈值，UI 不将它当作容量。未知小窗口应配置真实容量，以便提前压缩。其他环境变量及默认值见 `.env.example`。

## 计数和 usage 的含义

- 请求估算覆盖最终 system prompt、实际工具 schema、有效历史、旧摘要和本轮临时图片。历史图片保留引用，当前附件及 `view_images` 结果只在请求中临时注入，像素不会写入图状态。
- 文本采用 UTF-8 启发式，图片支持 `fixed`、`openai-tiles`、`gemini-tiles`。只有匹配的模型族或显式配置才启用尺寸算法；其他模型采用固定估算。只解析内联图片尺寸，计数不会下载远程 URL。这些算法用于预算，不能作为计费依据。
- 供应商 usage 支持 LangChain、OpenAI Responses/兼容接口与 Gemini 原生字段。缓存命中/写入是输入的子集，reasoning 是输出的子集，不重复相加。Gemini 原生 candidates 与 thoughts 分开时先合并。缺失、负数和无效值保持未知，合法的零值保留。
- 每个模型调用按 `run_id` 聚合流式 usage 增量，结束时以完整 usage 替换；摘要显式记录一次。`run.completed`、`run.failed`、`run.canceled` 的可选 `usage` 汇总此次运行内已观测到的主 Agent、子 Agent 和摘要调用。失败或取消后的数据可能不完整，供应商未报告的用量无法推算。
- `_contextUsage` / 快照内 `cumulativeUsage` 是该图已成功提交的主模型与摘要用量累计；子图分别保存。它不是完整会话账单，也不作圆环的分子。
- 最近一次真实输入量可作下次估算的锚点，再加减本地测得的内容变化。路由、system 或工具 schema 改变时丢弃锚点。安全判断采用本地估算与锚点估算的较大值；每次实测记录 `context.estimation.deviation`，不根据单次偏差自动修改全局系数。

## 整理与恢复

每次模型请求前检查完整请求预算；切换小窗口模型自然走同一检查。DeepAgents 的文件系统、子 Agent 和工具调用修复中间件保留，内置摘要中间件由 Loomic 的单一实现取代，避免双重压缩。

整理保留最新用户回合及完整并行工具调用组，将较早内容整理成摘要。摘要提示要求保留目标、约束、决策、未完成任务、文件路径、图片与任务引用，并区分用户要求和文档/工具中的内容。引用 ID 另行提取保留。摘要输入分块并按需合并，支持中文和 emoji 的 UTF-8 边界；最多调用 32 次，整次整理默认等待上限 60 秒。SDK 不响应取消时也会停止等待。

整理后重新计算完整预算，必须既减少内容，又低于触发阈值。过大的本次输入、无法整理的当前工具回合、空摘要、超时或整理失败会返回可操作提示；原始历史和既有摘要游标不被失败结果覆盖。

供应商明确报告 context overflow 时，最多执行一次紧急整理并重试一次。再次超限会终止；其他认证、网络或配额错误不会误判成上下文溢出。摘要自身超限作为整理失败结束，不递归重试。

图 checkpoint 保存原始消息和 `_summarizationEvent` 游标，只替换实际模型输入的投影。重启和多次整理后继续复用摘要；原始历史和图片仍可查看。成功摘要需随模型节点成功提交；若随后模型失败，下次请求可能再次整理原始历史，不会使用半提交结果。

## 事件、持久化和 UI

`context.updated` 事件携带 `runId`、`timestamp` 和 `status`：

```json
{
  "route": "provider/connection:model",
  "tokens": 90000,
  "source": "provider-based",
  "capacity": 200000,
  "capacitySource": "configuration",
  "inputBudget": 160000,
  "outputReserve": 8192,
  "updatedAt": "2026-11-03T12:00:00Z"
}
```

`tokens` 是当前快照下预计下次上下文占用（不含尚未发送的草稿）。`provider-based` 仍是估算，不宣称下一次请求已实测。运行结束后移除临时图片的估算量。子 Agent 不覆盖主 Agent 的窗口快照。

服务端和前端都将最新快照写入助手消息的隐藏 `context_status` block，复用消息存储及 WebSocket replay，无需新增数据库字段。刷新后可恢复；旧会话没有快照时不显示虚构数据。状态更新不打断文本 delta 合并。模型切换时分子、分母一起失效，等对应路由的新快照；自动选择时从 `/api/models` 的 `defaultModel` 确认路由。

发送按钮旁的圆环展示约 token 数。容量已知才显示比例，绿 <60%、黄 <80%、红 ≥80%；未知容量为灰色。点击或键盘展开可查看容量、比例及估算来源。`context.compacted` 转为持久化的 `system_notice`，可展开查看整理前后 tokens 与保留消息数。

## 验证与边界

测试覆盖精确连接容量、不同窗口预算、无 usage 降级、usage 去重、工具调用/摘要统计、溢出仅重试一次、连续整理与重启、摘要失败/超时/取消、当前大输入熔断、临时图片退出、WebSocket 持久化、圆环与路由切换。

不应把模拟测试当作生产测量。原计划中的“成功请求 usage 提取率 >90%”“估算偏差 ±20%”“中文偏差 <15%”需要对实际使用的各供应商采样后才能验收。可按 `context.estimation.deviation` 日志分路由分析；生产环境尚不能承诺这些指标。摘要保留关键事实也需要长期任务样本验证，失败保护不会消除模型摘要遗漏的可能。

2026-11-03 验证记录：`pnpm test` 通过（工作区 35、服务端 563、前端 349、共享包 162），`pnpm typecheck` 和 `pnpm build` 通过，38 个改动 TS/TSX 文件的 Biome 检查通过。预算、压缩、估算、usage 与模型容量等 7 个核心模块的语句/行覆盖率 92.93%、分支覆盖率 89.29%。全量测试高并发时曾触发既有磁盘清理测试 5 秒超时，单独复跑和最终全量复跑均通过；没有放宽测试超时或移除测试。

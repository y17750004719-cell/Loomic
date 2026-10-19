# Loomic 精简本地版改造方案

## Context（背景）

当前 Loomic 是一个完整的 SaaS 应用，包含用户认证、支付订阅、多用户协作等复杂功能。用户明确需求：

### 用户明确的需求
- ✅ **Agent 功能要保留** - 完整的 Agent、Skills、Workspace Skills 系统
- ❌ **多人协作不用** - 删除 Workspace 多用户管理
- ✅ **项目管理现在的效果直观保留** - 保留项目列表、缩略图等 UI
- ✅ **现有数据暂时保留** - 兼容现有 PostgreSQL 数据
- ✅ **外部 API 要保留** - 继续使用 change2pro
- 🔄 **未来可以接入更多外部供应商** - 需要设计多 Provider 架构

### 项目对比分析
- **Loomic**：30+ 张数据库表，PostgreSQL + Supabase，完整的用户系统和订阅计费
- **Toonflow**：JSON 文件存储，无用户认证，简化的余额查询，插件化的 Provider 系统

### 改造目标
创建一个**单用户本地版本**，移除商业化功能（支付、订阅、营销），但保留核心 AI 能力和直观的项目管理。

---

## 可以删除的功能模块

### 🔴 高优先级删除（P0 - 核心简化）

#### 1. 支付订阅系统（payments + LemonSqueezy）
**删除原因**：本地单用户无需订阅计费

**涉及文件**：
- `apps/server/src/features/payments/` 整个目录
- `apps/web/src/app/pricing/` 定价页面
- `apps/web/src/components/credits/` 中的订阅 UI（subscription-*.tsx）

**数据库表**：
- `payment_events`
- `subscriptions`

**替代方案**：
- 参考 Toonflow 的 `tfRechargeDialog.vue`
- 仅保留外部 API 平台的余额查询（change2pro）
- 充值跳转到外部平台网页

---

#### 2. 复杂积分系统（credits）
**删除原因**：本地应用无需内部积分事务管理

**⚠️ 保留内容（必须）**：
- 查询 change2pro 余额的 API 接口
- 余额显示组件
- `getBalance()` 方法

**删除内容**：
- 积分事务记录（`credit_transactions` 表）
- 每日签到领积分（`daily_credit_claims` 表）
- 积分购买套餐逻辑
- 水印系统

---

#### 3. 用户认证系统（Supabase Auth）
**删除原因**：本地单用户无需登录

**替代方案**：
- 应用启动时自动登录固定用户
- 配置文件存储用户信息：`~/.loomic/user.json`

---

#### 4. Workspace 多用户管理
**删除原因**：单用户无需成员管理和权限隔离

**简化后**：
- 固定单个 Workspace ID
- 所有数据关联到固定 workspace_id

---

#### 5. 品牌工具（Brand Kit）
**用户确认**：直接删除

**删除内容**：
- 整个 Brand Kit 功能模块
- Agent 工具中的 Brand Kit 支持
- 16 个前端组件
- 2 张数据库表

---

### 🟡 中优先级删除（P1 - UI 简化）

#### 6. Skills 系统
**用户确认**：暂时保持现状，后续再优化

**当前状态**：
- ✅ 界面已经够用（已安装/市场/导入 三标签）
- ✅ 搜索、筛选、启用/禁用功能完整
- ✅ 添加自定义规则功能

**Phase 2.5 取消**：不做任何修改，完整保留当前实现

---

## 实施阶段

### Phase 0：依赖分析（半天）
检查可以安全删除的功能

### Phase 1：删除支付、认证和 Brand Kit（2 天）
移除商业化功能，实现自动登录

### Phase 2：多 Provider 架构（2-3 天）
支持未来接入更多外部供应商

### Phase 3：Storage 本地化（2 天）
移除 Supabase Storage 依赖

### Phase 4：UI 清理和测试（1-2 天）
删除无用 UI，全面测试

**总计：7.5-9.5 天**

---

## 多 Provider 架构设计

### Provider 接口
```typescript
export interface ImageProvider {
  name: string;
  generateImage(params: ImageGenParams): Promise<ImageResult>;
  getBalance?(): Promise<number>;
}

export interface LLMProvider {
  name: string;
  chat(messages: Message[]): Promise<ChatResponse>;
  stream(messages: Message[]): AsyncIterator<ChatChunk>;
}
```

### 未来扩展路径
1. DeepSeek - LLM Provider
2. Replicate - 图片/视频模型
3. Metaso - MiniMax H3 视频
4. 本地 ComfyUI - 本地图片生成

---

## 验证清单

### 核心功能
- [x] 应用启动自动登录
- [x] 本地模式项目列表完整运行验证
- [x] 本地模式 Canvas 编辑器完整运行验证
- [x] 本地模式 Agent 认证、真实 DeepAgent、WebSocket 流式回复、PostgreSQL 消息保存与 checkpoint 重读验证（模型使用 FakeListChatModel，不访问外部 Provider）
- [ ] 真实 Provider 对话、图片/视频端到端生成验证：按用户要求跳过，不作为本次验收阻塞项
- [x] 本地模式 Skills 完整运行验证
- [ ] change2pro 余额接口成功返回实际余额：按用户要求跳过，不计为测试通过

---

**状态：单用户本地版改造及本地验收已完成；真实 Provider 实测按用户要求跳过。旧数据库表及认证兼容代码保留，具体边界见下文。**

## 实施状态（2026-10-18）

任务目标：完成单用户本地运行路径，保留 Agent、Skills、项目和 Canvas，将文件存储迁至本地，删除支付、订阅、内部积分、Brand Kit 与营销功能的应用代码，同时兼容既有 PostgreSQL 数据。真实 Provider 验证按用户要求跳过。

### Phase 0：依赖分析

- [x] 核对模块调用方、共享协议、测试、配置、前端入口及数据库兼容关系。
- [x] 优先保留现有数据，不删除旧数据库表、历史迁移或历史聊天格式。

### Phase 1：单用户与模块删除

- [x] 固定用户自动登录，默认身份文件 `~/.loomic/user.json`，固定个人 Workspace。
- [x] 删除支付服务、Lemon Squeezy 配置、Webhook、订阅 API 和浏览器支付脚本。
- [x] 删除内部积分服务、扣分、退款、每日领取、套餐限制、模型内部积分价格与水印逻辑。
- [x] 删除 Brand Kit 管理服务、Agent 工具、项目关联修改入口、页面、组件和前端 API。
- [x] 删除定价及营销页面；首页直接进入 `/home`，设置只保留 Profile 和 Agent。
- [x] 支付、Brand Kit、内部积分路由在 local 和 supabase 认证模式下均返回 404。

### Phase 2：Provider

- [x] 保留按连接配置的 Provider 架构，覆盖现有对话、图片及视频供应商。
- [x] 保留 `getBalance()` 和余额 API；两个余额组件统一查询外部平台并提供充值链接。
- [x] 余额保留小数，真实 0 与查询失败分开显示；默认余额地址不会重复拼接 `/v1`，请求设有超时。

### Phase 3：本地文件

- [x] 普通上传、Canvas 文件、项目缩略图、Agent 沙盒输出及图片/视频 executor 使用本地存储。
- [x] 本地 worker 不执行 Supabase Storage 孤儿清理。
- [x] 163 个首页素材随 Web 包发布到 `apps/web/public/home-seeds/`。
- [x] 增加 `pnpm --filter @loomic/server migrate:storage`，递归复制旧 Storage 对象，校验大小和已有文件内容，冲突时停止，不覆盖本地文件或删除源对象。
- [x] 当前数据库的 205 个 Storage 对象已复制到本地；第二次执行逐字节验证 205 个已有文件，零冲突。
- [x] 当前 26 条 `asset_objects` 记录逐项经本地 `/api/uploads/:id/file` 读取成功。
- [x] 历史聊天图片、附件及旧 Brand Kit 展示中的 Storage URL 在本地模式直接解析到本地文件，不先等待旧签名链接失败。

### Phase 4：验证

- [x] Biome、类型检查、全仓测试与 Web 生产构建通过。
- [x] 全仓自动测试：workspace 35、shared 30、server 252、web 158 项通过；4 项环境集成测试默认跳过。
- [x] 单独开启本地 Agent 集成测试：真实 DeepAgent、TCP WebSocket、PostgreSQL 聊天落盘、checkpoint 重读通过；仅模型使用可控替身，无外部请求。
- [x] 项目、Canvas、Skills、设置、缩略图与本地文件读取通过 smoke/浏览器验证。
- [x] 桌面 1440x1000、手机 390x844 检查余额弹窗和 Canvas，布局稳定后无溢出或脚本错误。
- [x] 浏览器验证拦截余额接口，不发送真实 Provider 请求；Canvas 检查未发出 Supabase Storage 请求。
- [x] 已归档本次已确认的 smoke 项目，集成测试创建的项目和 checkpoint 已清理。

### 按用户要求跳过

- [ ] 真实 Provider 对话、图片和视频生成实测。
- [ ] change2pro 实际余额查询。此前端点曾返回 HTTP 502；本轮未重试真实调用。

以上项目是跳过验收，不是测试通过。

### 数据兼容边界

- 原方案提到删除商业数据库表，但同时要求保留现有数据。本次删除其应用实现，保留旧表、列、历史迁移和聊天解析格式，不执行破坏性删表。
- 单用户模式绕过登录和成员管理；旧 Supabase 认证实现保留作兼容，不会恢复已删除的商业功能。
- 本地版仍使用 PostgreSQL、Supabase 数据 API/用户引导和 PGMQ worker，不是完全离线发行版。
- 本轮只迁移当前已配置数据库对应的 205 个 Storage 对象；切换其他历史数据库时，需要对其源 Storage 再运行迁移命令。

### 可重复验证命令

```bash
pnpm lint
pnpm --filter @loomic/shared build
pnpm typecheck
pnpm test
pnpm --filter @loomic/web build
pnpm --filter @loomic/server migrate:storage
cd apps/server
LOOMIC_TEST_LOCAL_AGENT=1 node --env-file=../../.env.local ./node_modules/vitest/vitest.mjs run src/ws/local-agent.integration.test.ts
```

上述本地 Agent 集成命令仅允许 loopback 数据库，模型使用 `FakeListChatModel`。真实 Provider 生成和实际余额查询仍属于用户明确跳过的验收项，不能写作测试通过。

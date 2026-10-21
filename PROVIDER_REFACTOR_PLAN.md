# Provider 配置系统重构 - 实施计划

**创建日期**: 2026-10-21  
**基于**: CODE_REVIEW.md  
**目标**: 完成 provider 配置系统重构的提交和后续优化

---

## 背景

当前变更涉及：
- 删除 change2pro 和 credits 系统
- 引入新的运行时 provider 配置
- 新增 Provider Settings UI
- 25 个文件，+241 行，-597 行

代码审查显示功能完整、安全处理正确，可以提交。但需要：
1. 提交前验证测试通过
2. 拆分为原子性 commits
3. 后续小重构改善代码组织

---

## 阶段 1：提交前验证（立即执行）

### 1.1 安装依赖并运行测试

```bash
# 确保 pnpm 已安装
which pnpm || npm install -g pnpm

# 安装项目依赖（如果未安装）
pnpm install

# 运行完整测试套件
pnpm test

# 类型检查
pnpm typecheck

# Lint 检查
pnpm lint
```

**预期结果**：
- 所有测试通过
- 无类型错误
- 无 lint 错误

**如果测试失败**：
- 记录失败的测试用例
- 修复后重新运行
- 不要跳过失败的测试

### 1.2 本地功能验证

```bash
# 启动开发服务器
pnpm dev

# 访问 http://localhost:3000 验证：
# 1. 侧边栏的 provider settings 入口显示正常
# 2. Settings → Providers 页面可以访问
# 3. 可以查看现有 provider 配置
# 4. 可以创建新的 provider 连接
# 5. 可以编辑和删除连接
# 6. 模型发现功能正常工作
```

**验证清单**：
- [ ] UI 渲染正常，无控制台错误
- [ ] Provider 列表加载正常
- [ ] 可以创建新连接（测试连接 ID、协议选择）
- [ ] API key 输入和脱敏显示正确
- [ ] 模型发现功能工作（"Fetch Models" 按钮）
- [ ] 可以导入模型到连接
- [ ] 可以编辑现有连接
- [ ] 可以删除连接
- [ ] Credits 相关 UI 已完全移除

### 1.3 环境变量检查

```bash
# 检查 .env 文件
cat .env.local | grep -i "CHANGE2PRO"

# 如果有残留，删除这些行：
# CHANGE2PRO_API_KEY=...
# CHANGE2PRO_BASE_URL=...
```

**验证**：
- [ ] 已删除所有 `CHANGE2PRO_*` 环境变量
- [ ] 新的 provider 配置格式已添加（如果需要）

### 1.4 代码清理检查

```bash
# 检查是否有遗留的 console.log（调试用）
git diff --cached | grep -i "console.log"

# 检查是否有 debugger 语句
git diff --cached | grep -i "debugger"
```

**清理**：
- [ ] 移除调试用的 console.log
- [ ] 移除 debugger 语句
- [ ] 移除注释掉的旧代码

---

## 阶段 2：Commit 拆分（推荐但可选）

### 为什么拆分？
- 每个 commit 职责单一，易于 review
- 方便定位问题（git bisect）
- 便于选择性回滚

### 拆分方案

#### Commit 1: 删除 credits 系统

```bash
git add \
  apps/web/src/components/credits/ \
  apps/web/src/hooks/use-credits.ts \
  apps/web/src/lib/credits-api.ts \
  apps/web/test/local-credits.test.tsx

git commit -m "refactor(web): remove credits system

- Delete credit-balance.tsx, credit-header-button.tsx
- Delete use-credits.ts hook and credits-api.ts client
- Remove corresponding tests

The credits feature has been replaced by the new provider
configuration system.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Commit 2: 删除 change2pro provider

```bash
git add \
  apps/server/src/generation/providers/change2pro-balance.test.ts \
  apps/server/src/generation/providers/change2pro-balance.ts \
  apps/server/src/http/provider-balance.ts

git commit -m "refactor(server): remove change2pro provider

- Delete change2pro-balance.ts and tests
- Remove provider-balance.ts API endpoint

This provider is no longer used and has been replaced by the
runtime provider configuration system.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Commit 3: 更新环境变量配置

```bash
git add apps/server/src/config/env.ts

git commit -m "refactor(server): remove change2pro environment variables

- Remove CHANGE2PRO_API_KEY and CHANGE2PRO_BASE_URL
- Clean up related configuration code

BREAKING CHANGE: CHANGE2PRO_* environment variables are no longer
supported. Use the new provider configuration system instead.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Commit 4: 添加模型分类系统

```bash
git add \
  packages/shared/src/model-category.ts \
  packages/shared/src/model-category.test.ts \
  packages/shared/src/index.ts \
  packages/shared/package.json

git commit -m "feat(shared): add model categorization system

- Add ModelCategory type: chat | image | video
- Add classifyModel() function for model classification
- Export from shared package for frontend/backend use
- Include comprehensive unit tests

This enables consistent model categorization across the application.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Commit 5: 添加运行时配置系统

```bash
git add \
  apps/server/src/config/runtime-provider-config.ts \
  apps/server/src/config/runtime-provider-config.test.ts

git commit -m "feat(server): add runtime provider config system

- Support dynamic provider configuration from environment variables
- Add protocol support: anthropic, openai, openrouter, vertex
- Implement atomic writes for config file updates
- Add API key encryption and masking
- Include comprehensive tests

Configuration is stored separately from code, allowing runtime
updates without redeployment.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Commit 6: 添加 Provider Settings API

```bash
git add \
  apps/server/src/http/provider-settings.ts \
  apps/server/src/http/provider-settings.test.ts

git commit -m "feat(server): add provider settings API

- GET /api/provider-settings - fetch all configurations
- PUT /api/provider-settings - batch update/create
- GET /api/provider-settings/models - model discovery
- PATCH /api/provider-settings/connections/:id - import models
- DELETE /api/provider-settings/:connectionId - delete connection
- API key masking for security
- Comprehensive error handling and tests

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Commit 7: 集成 provider 配置系统

```bash
git add \
  apps/server/src/app.ts \
  apps/server/src/server.ts \
  apps/server/src/worker.ts \
  apps/server/src/generation/providers/register-all.ts \
  apps/server/src/generation/providers/register-all.test.ts \
  apps/server/src/http/models.ts \
  apps/server/src/agent/deep-agent.ts \
  apps/server/src/app.test.ts

git commit -m "refactor(server): integrate provider config system

- Register provider-settings routes in app and server
- Update provider registration to use runtime config
- Remove old provider-balance routes
- Update agent to use new config system
- Update tests to reflect new architecture

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Commit 8: 添加前端 provider 组件

```bash
git add \
  apps/web/src/components/model-picker.tsx \
  apps/web/src/components/models-list.tsx \
  apps/web/src/components/provider-section.tsx \
  apps/web/src/components/user-avatar.tsx \
  apps/web/src/lib/provider-settings-api.ts

git commit -m "feat(web): add provider settings UI

- Add ModelPicker component for model selection
- Add ModelsList component for model display
- Add ProviderSection for managing provider connections
- Add UserAvatar component
- Add provider-settings API client

Provides a complete UI for managing provider configurations,
including connection creation, API key management, and model
discovery.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Commit 9: 更新导航和布局

```bash
git add \
  apps/web/src/components/app-sidebar.tsx \
  apps/web/src/app/(workspace)/layout.tsx \
  apps/web/src/app/(workspace)/settings/page.tsx \
  apps/web/src/app/canvas/page.tsx

git commit -m "refactor(web): replace credits with provider settings

- Remove CreditBalance from sidebar
- Add provider settings link with Settings2 icon
- Update settings page to include Providers tab
- Update layout to remove credits context

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Commit 10: 添加测试和更新 gitignore

```bash
git add \
  apps/web/test/model-picker.test.tsx \
  apps/web/test/models-list.test.tsx \
  apps/web/test/provider-section.test.tsx \
  apps/web/test/api-clients.test.ts \
  .gitignore

git commit -m "test: add provider settings tests

- Add model-picker component tests
- Add models-list component tests
- Add provider-section component tests
- Update api-clients tests
- Update .gitignore

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### 或者：单个 Commit

如果团队不要求拆分，可以使用单个 commit：

```bash
git add -A

git commit -m "refactor: replace change2pro with runtime provider config system

Major Changes:
- Remove change2pro and credits systems
- Add runtime provider configuration system
- Add Provider Settings API with model discovery
- Add Provider Settings UI with model picker
- Use shared model categorization system

BREAKING CHANGE: CHANGE2PRO_* environment variables are no longer
supported. Use the new provider configuration UI or environment
variable format.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## 阶段 3：提交和部署（完成验证后）

### 3.1 推送代码

```bash
# 推送到远程仓库
git push origin main

# 或者如果使用 feature branch
git push origin feature/provider-config-system
```

### 3.2 创建 Pull Request（如果需要）

**PR 标题**：
```
refactor: replace change2pro with runtime provider config system
```

**PR 描述**：
```markdown
## 修改内容

- 删除 change2pro 和 credits 系统
- 引入运行时 provider 配置系统
- 新增 Provider Settings UI
- 支持动态模型发现和导入

## 为什么修改

- 提高灵活性：provider 配置可以运行时修改，无需重新部署
- 改善安全性：API key 正确脱敏，配置独立存储
- 统一管理：所有 provider 使用统一的配置界面

## 测试

- [x] 本地测试通过
- [x] 类型检查通过
- [x] 手动功能验证完成
- [x] API key 脱敏验证正确

## Breaking Changes

- `CHANGE2PRO_API_KEY` 和 `CHANGE2PRO_BASE_URL` 环境变量不再支持
- 需要使用新的 provider 配置格式或 UI

## 迁移指南

详见 CODE_REVIEW.md 第 8 节

## 截图

（粘贴 Provider Settings UI 的截图）

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

### 3.3 部署前准备

**环境变量迁移**：
```bash
# 生产环境删除旧环境变量
unset CHANGE2PRO_API_KEY
unset CHANGE2PRO_BASE_URL

# 如需预配置 provider，使用新格式：
export PROVIDER_anthropic_CONNECTION_default_PROTOCOL=anthropic
export PROVIDER_anthropic_CONNECTION_default_API_KEY=sk-ant-your-key
export PROVIDER_anthropic_CONNECTION_default_MODELS=claude-3-opus,claude-3-sonnet
```

**数据库迁移**（如果需要）：
- 当前未涉及数据库 schema 变更
- 无需运行迁移脚本

**重启服务**：
```bash
# 部署新代码后重启应用
# 具体命令取决于部署方式
```

---

## 阶段 4：后续优化（1-2 周内）

### 4.1 小重构：拆分 ConnectionForm

**目标**：改善 `provider-section.tsx` 的文件浏览体验

**步骤**：

1. 创建新文件结构：
```bash
mkdir -p apps/web/src/components/providers
```

2. 提取 ConnectionForm：
```bash
# 将 ConnectionForm 函数（line 453-815）移动到新文件
apps/web/src/components/providers/connection-form.tsx
```

3. 更新主组件：
```typescript
// apps/web/src/components/provider-section.tsx
import { ConnectionForm } from './providers/connection-form';

// 保留 ProviderSection 和 ConnectionList
```

4. 验证重构：
```bash
pnpm typecheck
pnpm test
pnpm dev  # 手动测试功能
```

5. 提交重构：
```bash
git add apps/web/src/components/providers/
git add apps/web/src/components/provider-section.tsx

git commit -m "refactor(web): extract ConnectionForm component

- Move ConnectionForm to separate file (363 lines)
- Keep ProviderSection as main container (~280 lines)
- No functional changes, improve file browsability

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

**预期结果**：
- `provider-section.tsx`: ~280 行
- `providers/connection-form.tsx`: ~363 行
- 功能完全一致

### 4.2 文档补充（可选）

如果有外部用户或团队成员需要迁移：

**创建 MIGRATION.md**：
```markdown
# 环境变量迁移指南

## Change2Pro 系统移除

### 删除的环境变量
- `CHANGE2PRO_API_KEY`
- `CHANGE2PRO_BASE_URL`

### 新的配置方式

#### 方式 1：使用 UI（推荐）
1. 访问 Settings → Providers
2. 点击 "Add Connection"
3. 输入 provider 信息并保存

#### 方式 2：环境变量
格式：
PROVIDER_<provider_id>_CONNECTION_<connection_id>_PROTOCOL=<protocol>
PROVIDER_<provider_id>_CONNECTION_<connection_id>_API_KEY=<key>
PROVIDER_<provider_id>_CONNECTION_<connection_id>_MODELS=<models>

示例：
PROVIDER_anthropic_CONNECTION_default_PROTOCOL=anthropic
PROVIDER_anthropic_CONNECTION_default_API_KEY=sk-ant-xxx
PROVIDER_anthropic_CONNECTION_default_MODELS=claude-3-opus,claude-3-sonnet
```

### 4.3 其他优化（P2，按需处理）

**路由常量化**：
```typescript
// apps/web/src/lib/routes.ts
export const ROUTES = {
  SETTINGS_PROVIDERS: '/settings?tab=providers',
  // ...
} as const;

// 使用
import { ROUTES } from '@/lib/routes';
<Link href={ROUTES.SETTINGS_PROVIDERS}>
```

**错误响应统一**（如果团队需要）：
- 统一为 `{ error: { code, message } }` 格式
- 或在 API 文档中明确说明当前格式

**审计日志**（如果需要追踪）：
```typescript
app.log.info({
  userId: user.id,
  action: 'update_provider_connection',
  connectionId: id,
}, 'Provider connection updated');
```

---

## 阶段 5：监控和回滚（部署后）

### 5.1 部署后监控

**检查指标**：
- [ ] 应用启动成功，无崩溃
- [ ] Provider Settings API 响应正常
- [ ] UI 加载无错误
- [ ] 用户可以正常配置 provider
- [ ] 模型发现功能工作正常
- [ ] 无 API key 泄露（检查日志）

**监控日志**：
```bash
# 检查错误日志
tail -f /path/to/logs/error.log | grep -i "provider"

# 检查 API 调用
tail -f /path/to/logs/access.log | grep "/api/provider-settings"
```

### 5.2 回滚计划（如果出现问题）

**回滚步骤**：
```bash
# 回滚到上一个 commit
git revert HEAD

# 或者回滚到指定版本
git revert <commit-hash>

# 推送回滚
git push origin main

# 重新部署
# ...
```

**紧急回滚**（如果影响生产）：
```bash
# 直接回滚到上一个稳定版本
git reset --hard <last-stable-commit>
git push --force origin main

# 通知团队
# 重新部署
```

---

## 风险和缓解

### 风险 1：测试失败
**缓解**：阶段 1 必须完成，不跳过失败的测试

### 风险 2：生产环境配置丢失
**缓解**：
- 部署前备份现有环境变量
- 准备回滚脚本

### 风险 3：API key 泄露
**缓解**：
- 代码审查已确认脱敏处理正确
- 部署后检查日志

### 风险 4：用户不知道如何迁移
**缓解**：
- 提供 MIGRATION.md
- 团队内部沟通

---

## 时间估算

| 阶段 | 时间估算 | 优先级 |
|------|---------|--------|
| 阶段 1：提交前验证 | 1-2 小时 | P0 |
| 阶段 2：Commit 拆分 | 0.5-1 小时 | 可选 |
| 阶段 3：提交和部署 | 0.5 小时 | P0 |
| 阶段 4.1：拆分 ConnectionForm | 2-3 小时 | P1 |
| 阶段 4.2：文档补充 | 1 小时 | 可选 |
| 阶段 4.3：其他优化 | 按需 | P2 |
| 阶段 5：监控和回滚 | 持续 | P0 |

**总计**：
- 核心路径（P0）：2-3 小时
- 包含优化（P1）：5-7 小时

---

## 检查清单

### 提交前
- [ ] 所有测试通过
- [ ] 类型检查通过
- [ ] Lint 检查通过
- [ ] 本地功能验证完成
- [ ] 环境变量已清理
- [ ] 调试代码已移除
- [ ] Commit message 符合规范

### 提交后
- [ ] 代码已推送
- [ ] PR 已创建（如果需要）
- [ ] 团队已通知
- [ ] 部署计划已确认

### 部署后
- [ ] 应用启动正常
- [ ] API 响应正常
- [ ] UI 功能正常
- [ ] 无错误日志
- [ ] 监控指标正常

### 后续优化
- [ ] ConnectionForm 已拆分
- [ ] 文档已补充（如果需要）
- [ ] 其他优化已完成（按需）

---

**计划制定人**: Claude Opus 5.5  
**最后更新**: 2026-10-21

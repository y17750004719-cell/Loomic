# 供应商设置功能场景说明

## 问题覆盖范围

主计划文档 [provider-settings-fetch-models-improvement.md](provider-settings-fetch-models-improvement.md) 中的改进方案覆盖以下**所有场景**：

---

## 场景 1：创建全新供应商

**操作流程**：
1. 点击页面顶部的"+ Add Provider"
2. 填写表单：
   - Provider ID: `beeapi`（新的）
   - Connection ID: `deepseek`
   - Protocol: `Responses / OpenAI chat`
   - Base URL: `https://beeapi.ai`
   - API Key: `sk-xxxx`
3. **问题**：此时"获取模型"按钮**禁用**（因为 `editingConnectionId` 为 `null`）
4. **改进后**：填写完必填字段，按钮**立即启用**，点击后使用临时信息拉取模型

**前端状态**：
```tsx
mode = "create"
editingConnectionId = null
providerId = "beeapi"  // 新的
connectionId = "deepseek"
```

---

## 场景 2：为现有供应商添加新连接

**操作流程**：
1. 已有 Provider: `change2pro`，包含连接：
   - `change2pro-deepseek` (deepseek 模型)
   - `chat-responses` (GPT 模型)
   - `image-gemini` (Gemini 图像模型)
   - `image-openai` (OpenAI 图像模型)

2. 点击 `change2pro` 卡片右上角的"+ 添加连接"按钮

3. 填写表单：
   - Provider ID: `change2pro`（已存在，灰色不可编辑）
   - Connection ID: `video-generation`（新的）
   - Protocol: `Responses / OpenAI chat`
   - Base URL: `https://api.change2pro.com/v1`
   - API Key: `sk-yyyy`

4. **问题**：此时"获取模型"按钮**禁用**（因为 `editingConnectionId` 为 `null`）

5. **改进后**：填写完必填字段，按钮**立即启用**，点击后使用临时信息拉取模型

**前端状态**：
```tsx
mode = "create"           // ← 仍然是 create 模式！
editingConnectionId = null
providerId = "change2pro" // 已存在
connectionId = "video-generation"  // 新的
```

---

## 场景 3：编辑现有连接

**操作流程**：
1. 点击现有连接卡片的 "✏️ Edit" 按钮
2. 修改某些字段（如换一个 API Key）
3. **当前行为**："获取模型"按钮**启用**（因为 `editingConnectionId` 有值）
4. **改进后**：行为不变，继续使用已保存的 connectionId 拉取

**前端状态**：
```tsx
mode = "edit"
editingConnectionId = "chat-responses"  // 有值
providerId = "change2pro"
connectionId = "chat-responses"
```

---

## 核心判断逻辑

### 当前实现（有 Bug）

```tsx
// apps/web/src/components/providers/connection-form.tsx:220-226
<button
  disabled={!editingConnectionId || !keyPreview || data.clearApiKey}
  onClick={fetchModels}
>
  获取模型
</button>
```

**问题**：
- `!editingConnectionId` 导致场景 1 和场景 2 按钮禁用
- 只有场景 3（编辑模式）能拉取

### 改进后实现

```tsx
// 按钮启用条件
const canFetchModels = mode === "edit"
  ? !!(editingConnectionId && keyPreview && !data.clearApiKey)
  : !!(data.providerId && data.protocol && data.baseUrl && data.apiKey.trim());

<button
  disabled={!canFetchModels}
  onClick={fetchModels}
>
  {fetchingModels ? "Fetching..." : mode === "create" ? "Test & Fetch Models" : "Fetch Models"}
</button>
```

**逻辑**：
- **编辑模式**（场景 3）：需要 `editingConnectionId` + `keyPreview`
- **创建模式**（场景 1 + 场景 2）：只需填写完必填字段

---

## API 调用差异

### 编辑模式（场景 3）

```tsx
// 使用已保存的连接
const result = await fetchAvailableModels(token, {
  connectionId: editingConnectionId,
});
```

**后端**：
```
GET /api/provider-settings/models?connectionId=chat-responses
```

- 从数据库加载连接配置
- 使用保存的 API Key 和 Base URL

### 创建模式（场景 1 + 场景 2）

```tsx
// 使用临时表单数据
const result = await testConnectionModels(token, {
  providerId: data.providerId,
  protocol: data.protocol,
  baseUrl: data.baseUrl,
  apiKey: data.apiKey,
});
```

**后端（新增）**：
```
POST /api/provider-settings/models/preview
Body: {
  "providerId": "beeapi" | "change2pro",
  "protocol": "responses",
  "baseUrl": "https://beeapi.ai",
  "apiKey": "sk-xxxx"
}
```

- 不读取数据库
- 直接用 POST body 中的参数调用供应商 API
- 返回模型列表后丢弃，不保存

---

## 前端组件状态机

```
┌─────────────────────────────────────────────────────────────┐
│                       Provider Section                       │
└─────────────────────────────────────────────────────────────┘
                              │
                ┌─────────────┴────────────────┐
                │                              │
        [+ Add Provider]            [Existing Provider Card]
                │                              │
                ▼                              ▼
        ┌──────────────┐              ┌───────────────────┐
        │  Scenario 1  │              │  [+ 添加连接]      │
        │  New Provider│              └───────────────────┘
        └──────────────┘                       │
                │                              ▼
                │                      ┌──────────────┐
                │                      │  Scenario 2  │
                │                      │  Add to      │
                │                      │  Existing    │
                │                      └──────────────┘
                │                              │
                └──────────────┬───────────────┘
                               │
                               ▼
                    ┌─────────────────────┐
                    │  Connection Form    │
                    │  mode = "create"    │
                    │  editingId = null   │
                    └─────────────────────┘
                               │
                               │ 填写表单
                               ▼
                    ┌─────────────────────┐
                    │ Test & Fetch Models │ ← 新增功能
                    │  (临时信息拉取)     │
                    └─────────────────────┘
                               │
                               │ 确认模型列表
                               ▼
                    ┌─────────────────────┐
                    │    Save Connection  │
                    │  (一次性保存)       │
                    └─────────────────────┘
```

---

## 实现检查清单

### Phase 1-4：拉取模型功能（主计划）

- [ ] 后端新增 `POST /api/provider-settings/models/preview` 端点
- [ ] 前端新增 `testConnectionModels()` API 函数
- [ ] 更新 `connection-form.tsx` 中的 `fetchModels()` 逻辑
- [ ] 更新按钮启用条件：`mode === "create"` 时检查必填字段
- [ ] 更新按钮文案：创建模式显示 "Test & Fetch Models"

### Phase 5：Agent Model Selector 修复

- [ ] 修改 `displayLabel` 为固定 "Agent"
- [ ] 添加 `isModelSelected()` 辅助函数
- [ ] 替换所有 `model === m.id` 为 `isModelSelected(m, model)`

### 测试矩阵

| 场景 | 操作 | 预期结果 |
|------|------|----------|
| 场景 1 | 创建全新供应商 `beeapi` | 填写完必填字段后，按钮启用，可拉取模型 |
| 场景 2 | 为 `change2pro` 添加新连接 `video-generation` | 填写完必填字段后，按钮启用，可拉取模型 |
| 场景 3 | 编辑现有连接 `chat-responses` | 按钮保持启用，使用已保存的配置拉取模型 |
| Edge 1 | 创建模式下，API Key 无效 | 显示错误："API key is invalid"，用户修正后可重试 |
| Edge 2 | 创建模式下，Base URL 错误 | 显示错误："Failed to connect to provider"，用户修正后可重试 |
| Edge 3 | 拉取模型成功后修改 API Key | 模型列表保留，用户可以修改后重新拉取或直接保存 |

---

## 总结

主计划文档 [provider-settings-fetch-models-improvement.md](provider-settings-fetch-models-improvement.md) 已经**完整覆盖**了场景 1 和场景 2。

**关键点**：
1. `mode === "create"` 同时包含"创建新供应商"和"为现有供应商添加连接"
2. 两种情况下 `editingConnectionId` 都是 `null`
3. 改进方案对两种情况的处理逻辑完全相同
4. 不需要额外的代码修改

**用户体验提升**：
- **之前**：创建 → 保存 → 拉取模型 → 选择 → 再保存（2 次保存）
- **之后**：创建 → 拉取模型 → 选择 → 保存（1 次保存）

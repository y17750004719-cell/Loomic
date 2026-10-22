# 改进供应商设置：支持创建时拉取模型

## Context（背景）

当前用户体验问题：
- 用户在创建新供应商连接时，必须先保存连接才能点击"获取模型"按钮
- 流程繁琐：填写信息 → 保存 → 拉取模型 → 选择模型 → 再次保存
- 如果填写错误（如 API Key 无效），用户需要返回编辑，删除无效连接

**用户期望**：在填写信息后，**不保存**的情况下就能测试连接并拉取模型列表，确认配置正确后再一次性保存。

## 目标

### 核心功能改进

1. **允许在创建模式下使用临时信息拉取模型**：用户填写 Provider ID、Base URL、Protocol、API Key 后，立即可以点击"获取模型"
2. **不污染数据库**：拉取模型时不创建连接记录，只用临时数据调用供应商 API
3. **保持编辑模式的现有行为**：编辑已有连接时，继续使用已保存的 connectionId 拉取
4. **提供即时反馈**：拉取失败时显示详细错误（API Key 无效、URL 错误等），用户可以当场修正

### 附加 Bug 修复

**问题 1：Agent Model 选择器显示不一致**
- 当前：选择模型后，按钮有时显示模型名称（如 `gpt-6-sol`），有时显示 `Agent`
- 期望：**始终显示 "Agent"**，不显示具体模型名称

**问题 2：模型选中状态显示错误**
- 当前：某些模型选择后没有选中效果（checkmark 图标不显示）
- 原因：模型 ID 比对逻辑错误
- 期望：选中的模型始终显示 checkmark 和高亮背景

## 当前实现分析

### 前端流程

**文件**：`apps/web/src/components/providers/connection-form.tsx`

```tsx
// 当前 fetchModels 函数（78-104 行）
async function fetchModels() {
  if (!token || !editingConnectionId) return;  // ← 创建模式下 editingConnectionId 为 null
  setFetchingModels(true);
  setFetchError(null);
  try {
    const result = await fetchAvailableModels(token, {
      connectionId: editingConnectionId,  // ← 只能传已保存的 connectionId
    });
    // ...
  }
}
```

**问题**：
- `mode === "create"` 时，`editingConnectionId` 为 `null`
- 按钮 disabled 条件包含 `!editingConnectionId`（220 行）
- API 调用只支持传 `connectionId`，不支持传临时的连接参数

### 后端 API

**文件**：`apps/server/src/http/provider-settings.ts`

**当前端点**：`GET /api/provider-settings/models?connectionId=xxx`

```typescript
// 117-149 行
app.get("/api/provider-settings/models", async (request, reply) => {
  const user = await options.auth.authenticate(request);
  if (!user) return sendUnauthorized(reply);

  const { connectionId } = parsedQuery.data;
  const connections = options.store
    .getConnections()
    .filter(
      (connection) =>
        connection.enabled &&
        connection.apiKey &&
        (connectionId === undefined ||
          connection.connectionId === connectionId),
    );

  // ← 只查询已保存到 store 的连接
  if (connections.length === 0) {
    return reply.code(404).send({
      message: "Connection not found, disabled, or missing an API key.",
    });
  }

  // 调用 fetchModelsFromProvider(connection)
  // ...
});
```

**核心函数**：`fetchModelsFromProvider(connection)` (49-99 行)

```typescript
async function fetchModelsFromProvider(connection: ProviderConnection) {
  const baseUrl = connection.baseUrl.replace(/\/+$/, "");
  const isGemini = connection.protocol === "gemini";
  const url = isGemini
    ? `${baseUrl.replace(/\/v1(?:beta)?$/, "")}/v1beta/models`
    : `${baseUrl}${/\/v\d+(?:beta\d*)?$/.test(baseUrl) ? "" : "/v1"}/models`;

  const signal = AbortSignal.timeout(10_000);

  try {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${connection.apiKey}`,
        ...(isGemini ? { "x-goog-api-key": connection.apiKey ?? "" } : {}),
      },
      signal,
      redirect: "error",
    });
    // ...解析模型列表
  } catch {
    return {
      models: [],
      error: "Failed to fetch models. Check the connection URL and API key.",
    };
  }
}
```

**关键发现**：
- `fetchModelsFromProvider` 只需要 `ProviderConnection` 对象（包含 `providerId`, `connectionId`, `protocol`, `baseUrl`, `apiKey`）
- 实际上**不需要** `connectionId` 已经存在于数据库，只是当前 API 设计强制要求从 store 读取
- 可以新增一个接受临时参数的端点

## 改进方案

### 方案 A：新增 POST 端点支持临时参数（推荐）

**优点**：
- 前后向兼容，不影响现有编辑模式流程
- 清晰分离"测试临时连接"和"使用已保存连接"两种场景
- 安全性好，使用 POST 传递敏感数据（API Key）

**缺点**：
- 需要新增一个端点
- 前端需要判断 mode 选择不同的 API 调用

### 方案 B：修改现有 GET 端点，支持 query 参数或 body（不推荐）

**优点**：
- 只需修改一个端点

**缺点**：
- GET 请求不应包含 body（不符合 HTTP 规范）
- API Key 会出现在 URL query 中（安全风险）
- 逻辑复杂，需要区分是查询已保存连接还是临时连接

**结论**：采用 **方案 A**

## 详细实现计划

### Phase 1: 后端新增临时拉取端点

**文件**：`apps/server/src/http/provider-settings.ts`

#### 1.1 定义临时连接参数 schema

```typescript
const temporaryConnectionSchema = z
  .object({
    providerId: z
      .string()
      .min(1)
      .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i),
    protocol: z.enum(["responses", "openai-image", "gemini"]),
    baseUrl: z.string().url().refine(isHttpUrl),
    apiKey: z.string().trim().min(1).max(4096),
  })
  .strict();
```

#### 1.2 新增 POST 端点

在 `registerProviderSettingsRoutes` 函数中添加：

```typescript
app.post<{ Body: unknown }>(
  "/api/provider-settings/models/preview",
  async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return sendUnauthorized(reply);

    const parsed = temporaryConnectionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        message: "Invalid connection parameters.",
        details: parsed.error.errors,
      });
    }

    const { providerId, protocol, baseUrl, apiKey } = parsed.data;

    // 构造临时连接对象
    const tempConnection: ProviderConnection = {
      providerId,
      connectionId: "temp-preview", // 临时 ID，仅用于日志
      protocol,
      baseUrl,
      apiKey,
      capabilities: defaultCapabilities(protocol),
      models: [],
      enabled: true,
    };

    // 调用现有的拉取逻辑
    const result = await fetchModelsFromProvider(tempConnection);

    if (result.error) {
      return reply.code(502).send({
        message: result.error,
        total: 0,
        models: { chat: [], image: [], video: [] },
        raw: [],
        failures: [{ connectionId: "temp-preview", message: result.error }],
      });
    }

    // 分类模型
    const models = {
      chat: [] as string[],
      image: [] as string[],
      video: [] as string[],
    };
    for (const model of result.models) {
      models[classifyModel(model)].push(model);
    }
    for (const category of Object.values(models)) category.sort();

    return reply.send({
      total: result.models.length,
      models,
      raw: result.models,
      failures: [],
    });
  }
);
```

**位置**：插入到现有 `GET /api/provider-settings/models` 端点之后（约 189 行）

#### 1.3 重构 defaultCapabilities 函数为可导出

将 `defaultCapabilities` 移到 `isValidPatch` 之前，确保在路由注册函数内可访问：

```typescript
function defaultCapabilities(
  protocol: ProviderSettingsPatch["protocol"],
): ProviderConnection["capabilities"] {
  return protocol === "openai-image" ? ["image"] : ["chat"];
}
```

### Phase 2: 前端 API 客户端更新

**文件**：`apps/web/src/lib/provider-settings-api.ts`

#### 2.1 新增临时拉取模型函数

```typescript
export type TemporaryConnectionParams = {
  providerId: string;
  protocol: "responses" | "openai-image" | "gemini";
  baseUrl: string;
  apiKey: string;
};

export function fetchModelsFromTemporaryConnection(
  accessToken: string,
  params: TemporaryConnectionParams,
) {
  return requestProviderSettings<FetchModelsResponse>(
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    },
    "/api/provider-settings/models/preview",
  );
}
```

**位置**：在 `fetchAvailableModels` 函数之后（约 74 行）

### Phase 3: 前端表单组件更新

**文件**：`apps/web/src/components/providers/connection-form.tsx`

#### 3.1 更新 fetchModels 函数

```typescript
async function fetchModels() {
  if (!token) return;

  setFetchingModels(true);
  setFetchError(null);

  try {
    let result: FetchModelsResponse;

    if (mode === "create") {
      // 创建模式：使用临时参数拉取
      if (!data.providerId || !data.protocol || !data.baseUrl || !data.apiKey) {
        throw new Error("Please fill in Provider ID, Protocol, Base URL, and API Key first.");
      }

      result = await fetchModelsFromTemporaryConnection(token, {
        providerId: data.providerId,
        protocol: data.protocol,
        baseUrl: data.baseUrl,
        apiKey: data.apiKey,
      });
    } else {
      // 编辑模式：使用已保存的 connectionId
      if (!editingConnectionId) return;
      result = await fetchAvailableModels(token, {
        connectionId: editingConnectionId,
      });
    }

    if (result.total === 0) {
      const message = mode === "create"
        ? "No models found from this provider."
        : `No models found from connection "${editingConnectionId}".`;
      setFetchError(message);
      toast(message);
      return;
    }

    setFetchedModels(result);
    success(`Found ${result.total} model(s).`);
  } catch (fetchError) {
    const message =
      fetchError instanceof Error
        ? fetchError.message
        : "Failed to fetch models.";
    setFetchError(message);
    showError(message);
  } finally {
    setFetchingModels(false);
  }
}
```

#### 3.2 更新按钮 disabled 条件

```tsx
<Button
  type="button"
  variant="outline"
  size="sm"
  onClick={fetchModels}
  disabled={
    saving ||
    fetchingModels ||
    !token ||
    (mode === "edit" && (!editingConnectionId || !keyPreview || data.clearApiKey)) ||
    (mode === "create" && (!data.providerId || !data.protocol || !data.baseUrl || !data.apiKey))
  }
  title={
    mode === "create"
      ? !data.providerId || !data.protocol || !data.baseUrl || !data.apiKey
        ? "Please fill in Provider ID, Protocol, Base URL, and API Key"
        : "Test this connection and fetch available models"
      : !editingConnectionId
        ? "Please save this connection first"
        : !keyPreview || data.clearApiKey
          ? "Save an API key before fetching models"
          : "Fetch available models from this saved connection"
  }
>
  {fetchingModels ? (
    <Loader2
      aria-hidden="true"
      className="animate-spin motion-reduce:animate-none"
    />
  ) : (
    <RefreshCw aria-hidden="true" />
  )}
  {fetchingModels ? "Fetching..." : mode === "create" ? "Test & Fetch Models" : "Fetch Models"}
</Button>
```

**关键变化**：
- 创建模式下，只要填写了必填字段就启用按钮
- 按钮文案区分创建和编辑模式（"Test & Fetch Models" vs "Fetch Models"）
- tooltip 提示更明确

#### 3.3 更新导入语句

在文件顶部添加：

```typescript
import {
  type FetchModelsResponse,
  type ProviderSettingsConnection,
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection, // ← 新增
  updateProviderConnection,
} from "@/lib/provider-settings-api";
```

### Phase 4: 表单验证增强（可选，但推荐）

**文件**：`apps/web/src/components/providers/connection-form.tsx`

#### 4.1 添加实时字段验证

在输入框下方显示格式错误提示：

```tsx
{/* Provider ID 字段 */}
<div className="space-y-2">
  <Label htmlFor="provider-id">Provider ID</Label>
  <Input
    id="provider-id"
    required
    value={data.providerId}
    onChange={(event) => set("providerId", event.target.value)}
    placeholder="openai"
    aria-invalid={
      data.providerId && !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(data.providerId)
    }
  />
  {data.providerId && !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(data.providerId) && (
    <p className="text-xs text-destructive">
      Only lowercase letters, numbers, hyphens, and underscores allowed (no dots)
    </p>
  )}
</div>

{/* Connection ID 字段 */}
<div className="space-y-2">
  <Label htmlFor="connection-id">Connection ID</Label>
  <Input
    id="connection-id"
    required
    disabled={mode === "edit"}
    value={data.connectionId}
    onChange={(event) => set("connectionId", event.target.value)}
    placeholder="image-openai"
    aria-invalid={
      data.connectionId && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.connectionId)
    }
  />
  {data.connectionId && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.connectionId) && (
    <p className="text-xs text-destructive">
      Only lowercase letters, numbers, and single hyphens allowed
    </p>
  )}
  {mode === "edit" && (
    <p className="text-xs text-muted-foreground">
      Connection ID cannot be changed after creation.
    </p>
  )}
</div>
```

## 验证测试

### 测试用例 1：创建新连接并拉取模型

**步骤**：
1. 打开 Provider Settings
2. 点击"Add Connection"
3. 填写：
   - Provider ID: `beeapi`
   - Connection ID: `deepseek`
   - Protocol: `Responses / OpenAI chat`
   - Base URL: `https://beeapi.ai`
   - API Key: `[有效的 key]`
4. **不点击 Save**，直接点击"Test & Fetch Models"

**预期结果**：
- 显示 loading 状态
- 成功后显示模型列表（如 `deepseek-chat`, `deepseek-reasoner`）
- 用户可以选择模型
- 点击 Save 一次性保存所有配置

### 测试用例 2：API Key 无效

**步骤**：
1. 填写正确的 Provider ID、Base URL
2. 填写无效的 API Key
3. 点击"Test & Fetch Models"

**预期结果**：
- 显示错误信息："HTTP 401" 或 "Invalid API key"
- 用户修改 API Key 后可以重新测试
- **不会**创建无效的连接记录

### 测试用例 3：Base URL 格式错误

**步骤**：
1. 填写 Base URL 为 `beeapi.ai`（缺少 https://）
2. 点击"Test & Fetch Models"

**预期结果**：
- 后端返回 400 错误："Invalid connection parameters."
- 前端显示错误信息
- 用户修正后可以重新测试

### 测试用例 4：编辑模式保持原有行为

**步骤**：
1. 编辑已有连接
2. 点击"Fetch Models"

**预期结果**：
- 使用原有的 GET 端点（`?connectionId=xxx`）
- 使用已保存的配置拉取模型
- 行为与改进前完全一致

## 安全考虑

### 1. API Key 保护

- POST body 传输，不会出现在 URL 中
- HTTPS 加密传输
- 不存储到数据库，只用于临时测试
- 请求完成后立即丢弃

### 2. 速率限制（Rate Limiting）

**问题**：用户可能多次点击"Test & Fetch Models"，导致频繁调用供应商 API

**解决方案**：
- 前端：在 `fetchingModels` 状态下禁用按钮
- 后端：可以添加每用户速率限制（如 5 次/分钟）

**实现**（可选）：

```typescript
// apps/server/src/http/provider-settings.ts
const fetchLimiter = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const limit = fetchLimiter.get(userId);

  if (!limit || now > limit.resetAt) {
    fetchLimiter.set(userId, { count: 1, resetAt: now + 60_000 });
    return true;
  }

  if (limit.count >= 5) return false;

  limit.count++;
  return true;
}

// 在 POST /models/preview 端点中使用
if (!checkRateLimit(user.id)) {
  return reply.code(429).send({
    message: "Too many fetch requests. Please wait a minute.",
  });
}
```

### 3. 输入验证

- 后端使用 Zod schema 严格验证所有参数
- Base URL 格式检查（不允许包含认证信息、查询参数）
- Provider ID / Protocol 枚举验证
- API Key 长度限制（1-4096 字符）

---

## Phase 5: 修复 Agent Model Selector Bug

### 5.1 问题诊断

**当前代码**：`apps/web/src/components/agent-model-selector.tsx`

#### Bug 1：按钮显示不一致

```tsx
// 第 97 行
const displayLabel = selectedModel ? selectedModel.name : "Agent";
```

**问题**：
- 当选择模型后，`displayLabel` 显示模型名称（如 `gpt-6-sol`）
- 未选择时才显示 `Agent`

**期望**：始终显示 `Agent`

#### Bug 2：选中状态判断错误

```tsx
// 第 230 行
model === m.id
```

**问题**：
- `model` 是 `string | null`（存储的 model ID，可能是复合格式如 `beeapi/responses:deepseek-v4.1-flash`）
- `m.id` 是后端返回的 model ID
- 但实际存储的格式可能不匹配：
  - 存储：`toModelId(selection)` → `providerId/connectionId:model`
  - 比对：直接用 `m.id`

**导致**：某些自定义供应商的模型无法正确显示选中状态

### 5.2 修复方案

#### 修复 1：始终显示 "Agent"

```tsx
// apps/web/src/components/agent-model-selector.tsx:97
- const displayLabel = selectedModel ? selectedModel.name : "Agent";
+ const displayLabel = "Agent";
```

#### 修复 2：修正选中状态判断

**修复方法：在组件中规范化比对**

```tsx
// 在 AgentModelSelector 组件中，添加辅助函数
function isModelSelected(m: ModelOption, currentModel: string | null): boolean {
  if (!currentModel) return false;

  // 尝试解析当前选中的 model ID
  const colonIndex = currentModel.indexOf(":");
  if (colonIndex <= 0) {
    // 简单格式：直接比对 model name
    return currentModel === m.model || currentModel === m.id;
  }

  // 复合格式：提取 providerId/connectionId:model
  const route = currentModel.slice(0, colonIndex);
  const modelName = currentModel.slice(colonIndex + 1);

  const slashIndex = route.indexOf("/");
  if (slashIndex <= 0) {
    return modelName === m.model || modelName === m.id;
  }

  const providerId = route.slice(0, slashIndex);
  const connectionId = route.slice(slashIndex + 1);

  // 匹配规则：
  // 1. model name 相同
  // 2. providerId 匹配
  // 3. connectionId 匹配
  return (
    (modelName === m.model || modelName === m.id) &&
    (m.providerId === providerId || m.provider === providerId) &&
    (m.connectionId === connectionId)
  );
}

// 使用
<button
  className={`... ${
    isModelSelected(m, model)
      ? "bg-accent/10 text-accent-foreground"
      : "hover:bg-muted"
  }`}
>
  <span className="flex-1 text-left">{m.name}</span>
  {isModelSelected(m, model) && (
    <svg>...</svg>
  )}
</button>
```

**选择这个方案的原因**：
- 不修改现有存储逻辑，向后兼容
- 只修改 UI 层的比对逻辑
- 更安全，不影响其他使用 `useAgentModel` 的地方

### 5.3 测试场景

**测试 1：显示标签**
1. 选择任意模型
2. 预期：按钮显示 "Agent"（不显示模型名称）

**测试 2：内置供应商选中状态**
1. 选择 OpenAI 的 `gpt-4`
2. 关闭菜单再打开
3. 预期：`gpt-4` 显示 checkmark 和高亮背景

**测试 3：自定义供应商选中状态**
1. 添加 `beeapi` 供应商，connectionId 为 `deepseek`
2. 拉取模型后选择 `deepseek-v4.1-flash`
3. 关闭菜单再打开
4. 预期：`deepseek-v4.1-flash` 显示 checkmark 和高亮背景

**测试 4：跨会话持久化**
1. 选择一个模型
2. 刷新页面
3. 预期：选中状态保持，按钮仍显示 "Agent"

### 5.4 实施步骤

```bash
# 1. 修改 AgentModelSelector 组件
# apps/web/src/components/agent-model-selector.tsx

# 2. 添加 isModelSelected 辅助函数（97 行之前）
# 3. 修改 displayLabel 为固定 "Agent"（97 行）
# 4. 替换所有 model === m.id 为 isModelSelected(m, model)（230 行、237 行）

# 5. 测试
npm run dev
# 打开 http://localhost:3000
# 依次测试上述 4 个场景
```

## 相关文件清单

**后端修改**：
- [apps/server/src/http/provider-settings.ts](apps/server/src/http/provider-settings.ts) - 新增 POST 端点

**前端修改**：
- [apps/web/src/lib/provider-settings-api.ts](apps/web/src/lib/provider-settings-api.ts) - 新增 API 函数
- [apps/web/src/components/providers/connection-form.tsx](apps/web/src/components/providers/connection-form.tsx) - 更新表单逻辑
- [apps/web/src/components/agent-model-selector.tsx](apps/web/src/components/agent-model-selector.tsx) - 修复显示和选中状态

**类型定义**：
- [packages/shared/src/contracts.ts](packages/shared/src/contracts.ts) - 如需共享类型（可选）

## 后续优化建议

### 1. 连接测试按钮

除了"拉取模型"，可以增加一个"Test Connection"按钮，只验证 URL 和 API Key 是否有效（不拉取完整模型列表）：

```typescript
// 后端简化测试端点
POST /api/provider-settings/test
// 只调用 /models 端点检查认证，不解析完整列表
```

### 2. 模型缓存

对于常见供应商（OpenAI、Anthropic 等），可以缓存模型列表，减少 API 调用：

```typescript
const modelCache = new Map<string, { models: string[]; cachedAt: number }>();
const CACHE_TTL = 3600_000; // 1 小时
```

### 3. 错误信息本地化

当前错误信息是英文，可以添加中文翻译：

```typescript
const errorMessages = {
  "HTTP 401": "API 密钥无效",
  "HTTP 404": "API 端点未找到，请检查 Base URL",
  "Request timed out": "请求超时，请检查网络连接",
};
```

### 4. 表单自动保存草稿

用户填写到一半关闭页面，下次打开时自动恢复：

```typescript
// 使用 localStorage 保存草稿
useEffect(() => {
  if (mode === "create") {
    localStorage.setItem("provider-draft", JSON.stringify(data));
  }
}, [data, mode]);
```

## 不检查的部分

- 已有连接的编辑流程（保持不变）
- 删除连接的逻辑（与本次改进无关）
- 模型分类逻辑（复用现有的 `classifyModel` 函数）
- 环境变量存储逻辑（与拉取模型无关）

## 风险

- **向后兼容性**：新端点是新增的，不影响现有功能 ✅
- **性能**：临时拉取模型会增加对供应商 API 的调用频率，建议添加速率限制 ⚠️
- **安全**：API Key 通过 POST body 传输，比 query 参数更安全 ✅
- **用户体验**：大幅改善，用户可以在保存前验证配置 ✅

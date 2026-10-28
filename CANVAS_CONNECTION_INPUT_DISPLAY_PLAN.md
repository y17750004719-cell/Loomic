# Loomic 画布连接输入自动显示实现计划

## 📋 需求说明

**当前问题**：
- ✅ 连接线已经可以创建（猫图 → 图片生成器）
- ❌ 右边的图片生成器面板没有显示左边的猫图
- ❌ 数据只在点击生成按钮时才读取

**期望效果**（参考截图 5.png）：
- 连接创建后，左边的输入图片**立即显示**在右边面板的参考图预览区
- 就像手动上传参考图一样，显示缩略图，可以删除
- 用户可以直观看到哪些输入已连接

---

## 🎯 实现目标

### 核心功能

**自动加载连接输入**：
1. 图片生成器面板打开时，检查是否有连接的输入
2. 如果有，自动加载连接的图片并显示为参考图
3. 参考图可以删除（断开连接或仅从面板移除）

**与现有功能兼容**：
- 保持手动上传参考图的功能
- 生成时合并手动上传和连接输入的图片
- 不影响现有的数据传输逻辑

---

## 📦 实现方案

### 方案：useEffect 自动加载连接输入

在 `ImageGeneratorPanel` 打开时，通过 `useEffect` 自动读取连接的图片并填充到 `refImages` 状态。

**核心思路**：
```typescript
// 面板打开时
useEffect(() => {
  // 1. 调用 getConnectedImageInputs 获取连接的图片 URL
  const connectedUrls = getConnectedImageInputs(excalidrawApi, elementId, connections);

  // 2. 将 URL 转为 data URL
  const dataUrls = await Promise.all(
    connectedUrls.map(url => fetchAsDataURL(url))
  );

  // 3. 填充到 refImages 状态，显示缩略图
  setRefImages(dataUrls.map(dataUrl => ({
    id: createGeneratorId(),
    dataUrl,
    file: new File([], "connected-input.png"),  // 占位文件
    isFromConnection: true  // 标记为连接输入
  })));
}, [elementId, connections]);
```

**优点**：
- 代码改动最小（只修改 1 个组件）
- 不破坏现有逻辑
- 用户体验直观

---

## 🔧 实现步骤

### Step 1: 扩展 refImages 类型（5分钟）

**文件**：`apps/web/src/components/canvas/image-generator-panel.tsx`

**修改位置**：第 77-79 行

**修改前**：
```typescript
const [refImages, setRefImages] = useState<
  Array<{ id: string; dataUrl: string; file: File }>
>([]);
```

**修改后**：
```typescript
const [refImages, setRefImages] = useState<
  Array<{
    id: string;
    dataUrl: string;
    file: File;
    isFromConnection?: boolean;  // 新增：标记是否来自连接
  }>
>([]);
```

**原因**：
- 区分手动上传和连接输入的图片
- 便于后续处理删除逻辑

---

### Step 2: 添加自动加载逻辑（30分钟）

**文件**：`apps/web/src/components/canvas/image-generator-panel.tsx`

**插入位置**：第 81 行之后（`refInputRef` 定义之后）

**新增代码**：
```typescript
// 自动加载连接输入
useEffect(() => {
  if (!connections || connections.length === 0) return;

  let cancelled = false;

  (async () => {
    try {
      // 1. 获取连接的图片 URL
      const connectedUrls = getConnectedImageInputs(
        excalidrawApi,
        elementId,
        connections
      );

      if (connectedUrls.length === 0 || cancelled) return;

      // 2. 转换为 data URL
      const dataUrls = await Promise.all(
        connectedUrls.map((url) =>
          url.startsWith("data:") ? url : fetchAsDataURL(url)
        )
      );

      if (cancelled) return;

      // 3. 填充到 refImages（只添加连接输入，不覆盖手动上传的）
      setRefImages((prev) => {
        // 移除旧的连接输入
        const manuallyUploaded = prev.filter((img) => !img.isFromConnection);

        // 添加新的连接输入
        const connected = dataUrls.map((dataUrl) => ({
          id: createGeneratorId(),
          dataUrl,
          file: new File([], "connected-input.png", { type: "image/png" }),
          isFromConnection: true,
        }));

        return [...manuallyUploaded, ...connected];
      });
    } catch (error) {
      console.warn("[image-gen] Failed to load connected inputs:", error);
      // 静默失败，不影响面板使用
    }
  })();

  return () => {
    cancelled = true;
  };
}, [excalidrawApi, elementId, connections]);
```

**需要导入的函数**：
```typescript
import { useEffect } from "react";  // 已有
import {
  getConnectedImageInputs,
  fetchAsDataURL
} from "../../lib/canvas-elements";  // 新增
```

**关键点**：
- ✅ 使用 `useEffect` 监听 `connections` 变化
- ✅ 异步加载图片，避免阻塞 UI
- ✅ `cancelled` 标志防止组件卸载后的状态更新
- ✅ 保留手动上传的参考图
- ✅ 错误静默处理，不影响面板使用

---

### Step 3: 更新删除逻辑（可选，10分钟）

**文件**：`apps/web/src/components/canvas/image-generator-panel.tsx`

**修改位置**：第 233-242 行（删除按钮的 `onClick`）

**当前逻辑**：
```typescript
onClick={() =>
  setRefImages((prev) =>
    prev.filter((r) => r.id !== img.id),
  )
}
```

**优化后**（可选）：
```typescript
onClick={() => {
  setRefImages((prev) =>
    prev.filter((r) => r.id !== img.id),
  );

  // 如果删除的是连接输入，可以选择：
  // 1. 仅从面板移除（当前行为）
  // 2. 同时断开连接（需要调用连接删除逻辑）

  // 推荐：仅从面板移除，连接保持
  // 因为用户可能只是临时不想要这个参考图
}}
```

**建议**：
- 当前实现：删除只影响面板显示，不断开连接
- 未来优化：可以添加"断开连接"的选项

---

### Step 4: 测试验证（20分钟）

#### 4.1 手动测试

**测试场景 1：连接已存在**
1. 启动开发服务器：`pnpm dev`
2. 打开画布，上传一张图片（猫图）
3. 创建一个图片生成器组件
4. 从猫图拖线连接到生成器
5. 双击生成器打开面板

**预期结果**：
- ✅ 面板左下角显示猫图的缩略图
- ✅ 缩略图可以点击删除
- ✅ 删除后可以重新手动上传

**测试场景 2：连接后创建**
1. 打开画布，上传一张图片
2. 创建图片生成器，打开面板
3. 不关闭面板，从外部图片拖线连接到生成器

**预期结果**：
- ✅ 面板实时显示新连接的图片（因为 `useEffect` 监听 `connections`）

**测试场景 3：手动上传 + 连接输入**
1. 打开生成器面板
2. 手动上传一张参考图
3. 从外部图片拖线连接到生成器

**预期结果**：
- ✅ 面板同时显示手动上传和连接输入的图片
- ✅ 两者可以独立删除

**测试场景 4：生成功能**
1. 面板有连接输入的图片
2. 输入提示词："这只猫戴着帽子"
3. 点击生成按钮

**预期结果**：
- ✅ 生成时使用连接输入作为参考图
- ✅ 生成结果与手动上传参考图的效果一致

#### 4.2 边界情况测试

**测试 1：连接的图片加载失败**
- 模拟：删除 OSS 上的图片文件
- 预期：静默失败，console 有 warning，面板正常使用

**测试 2：快速切换连接**
- 操作：删除连接，立即创建新连接
- 预期：面板更新为新连接的图片

**测试 3：多个连接**
- 操作：从多个图片连接到同一个生成器
- 预期：所有连接的图片都显示在参考图区域

**测试 4：连接断开**
- 操作：删除连接线（不是删除面板里的缩略图）
- 预期：面板里的连接输入图片消失

---

## 📝 代码改动总结

### 修改的文件

**1. `apps/web/src/components/canvas/image-generator-panel.tsx`**
   - 扩展 `refImages` 类型定义（+1 行）
   - 添加 `useEffect` 自动加载逻辑（+50 行）
   - 导入 `getConnectedImageInputs` 和 `fetchAsDataURL`（+4 行）

**总计**：~55 行新增代码

### 不需要修改的文件

- ✅ `apps/web/src/hooks/use-image-generator-panel.ts`（生成逻辑已支持连接输入）
- ✅ `apps/web/src/lib/canvas-elements.ts`（`getConnectedImageInputs` 已实现）
- ✅ 连接线创建逻辑（已完成）
- ✅ 数据持久化逻辑（已完成）

---

## 🎨 UI 效果对比

### 修改前（当前）
```
┌─────────────────────────────────────┐
│ 图片生成器面板                       │
│                                     │
│ 今天我们要创作什么                   │
│ [文本框]                            │
│                                     │
│ [模型选择] [📷]  ← 空的             │
│             中・auto・1张  [⚡生成]  │
└─────────────────────────────────────┘
```

### 修改后（期望）
```
┌─────────────────────────────────────┐
│ 图片生成器面板                       │
│                                     │
│ 今天我们要创作什么                   │
│ [文本框]                            │
│                                     │
│ [模型选择] [📷] [🐱] ← 自动显示猫图  │
│             中・auto・1张  [⚡生成]  │
└─────────────────────────────────────┘
```

**视觉一致性**：
- 连接输入的缩略图与手动上传的样式完全一致
- 都是 `7x7` 的圆角小图
- 都有 `border border-border` 边框
- 鼠标悬停显示删除按钮

---

## ⚠️ 注意事项

### 1. 性能考虑

**问题**：每次打开面板都要加载图片
**优化**（可选）：
```typescript
// 缓存已加载的图片
const loadedImagesCache = useRef<Map<string, string>>(new Map());

// 在 useEffect 中
const cachedDataUrl = loadedImagesCache.current.get(url);
if (cachedDataUrl) {
  return cachedDataUrl;
}
const dataUrl = await fetchAsDataURL(url);
loadedImagesCache.current.set(url, dataUrl);
```

**建议**：第一版不做缓存，观察实际性能

### 2. 错误处理

**当前策略**：静默失败
- 图片加载失败时不阻塞面板
- console.warn 记录错误，便于调试
- 用户可以继续手动上传

**未来优化**（可选）：
- 显示占位符："连接的图片加载失败"
- 提供重试按钮

### 3. 用户体验细节

**连接输入的视觉区分**（可选）：
```typescript
// 在缩略图上添加小图标，区分连接输入和手动上传
{img.isFromConnection && (
  <div className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-green-500"
       title="来自连接" />
)}
```

**建议**：第一版不做区分，保持简洁

### 4. 数据一致性

**问题**：面板删除图片后，连接依然存在
**当前行为**：
- 删除只影响面板的 `refImages` 状态
- 连接关系保持不变
- 重新打开面板，图片会再次加载

**未来优化**（可选）：
- 删除连接输入时，同步删除连接线
- 需要调用连接删除逻辑

---

## 🚀 执行计划

### Phase 1: 实现核心功能（30分钟）

**步骤**：
1. ✅ 扩展 `refImages` 类型（+1 行）
2. ✅ 添加导入语句（+4 行）
3. ✅ 添加 `useEffect` 自动加载逻辑（+50 行）
4. ✅ 类型检查：`pnpm type-check`
5. ✅ Biome 检查：`pnpm biome:check`

### Phase 2: 手动测试（20分钟）

**步骤**：
1. ✅ 启动开发服务器：`pnpm dev`
2. ✅ 测试场景 1-4（见 Step 4.1）
3. ✅ 边界情况测试（见 Step 4.2）

### Phase 3: 验证和优化（10分钟）

**验证清单**：
- [ ] 连接创建后，图片立即显示
- [ ] 手动上传 + 连接输入共存
- [ ] 删除功能正常
- [ ] 生成功能正常
- [ ] 无 console 错误（只允许 warning）

**可选优化**（延后）：
- [ ] 添加加载状态提示
- [ ] 视觉区分连接输入
- [ ] 删除时同步断开连接

---

## 📊 成功标准

**必须满足**：
1. ✅ 连接创建后，输入图片自动显示在面板
2. ✅ 显示效果与手动上传一致
3. ✅ 不破坏现有功能（手动上传、生成）
4. ✅ 类型检查和 Biome 检查通过

**用户体验**：
- ✅ 用户可以直观看到哪些输入已连接
- ✅ 不需要点击生成才能看到输入
- ✅ 参考图可以删除

---

## 🔍 技术细节参考

### 关键函数说明

#### `getConnectedImageInputs`
**位置**：`apps/web/src/lib/canvas-elements.ts`
**作用**：获取连接到指定元素的输入图片 URL
**签名**：
```typescript
export function getConnectedImageInputs(
  api: Pick<ExcalidrawApi, "getSceneElements" | "getFiles">,
  elementId: string,
  canvasConnections?: readonly ElementConnection[],
): string[]
```

**返回值**：
- `string[]`：图片 URL 数组
- 可能是 `data:` URL（Base64）
- 可能是 `https://` URL（OSS）

#### `fetchAsDataURL`
**位置**：`apps/web/src/lib/canvas-elements.ts`
**作用**：将 HTTP(S) URL 转为 data URL
**签名**：
```typescript
export function fetchAsDataURL(url: string): Promise<string>
```

**行为**：
- 如果输入已经是 `data:` URL，直接返回
- 否则通过服务端 API 获取并转换

### 数据流图

```
┌──────────────────┐
│  画布连接创建     │
│  (connections)   │
└────────┬─────────┘
         │
         ▼
┌──────────────────────────────────┐
│  图片生成器面板打开               │
│  useEffect 监听 connections      │
└────────┬─────────────────────────┘
         │
         ▼
┌──────────────────────────────────┐
│  getConnectedImageInputs         │
│  读取连接的图片 URL               │
└────────┬─────────────────────────┘
         │
         ▼
┌──────────────────────────────────┐
│  fetchAsDataURL                  │
│  转换为 data URL                 │
└────────┬─────────────────────────┘
         │
         ▼
┌──────────────────────────────────┐
│  setRefImages                    │
│  填充到参考图状态                 │
└────────┬─────────────────────────┘
         │
         ▼
┌──────────────────────────────────┐
│  UI 渲染缩略图                    │
│  显示在面板左下角                 │
└──────────────────────────────────┘
```

---

## 📞 遇到问题时

### 问题 1：图片不显示

**排查步骤**：
1. 检查 console 是否有错误
2. 确认 `connections` 是否正确传入
3. 确认 `getConnectedImageInputs` 返回的 URL
4. 确认 `fetchAsDataURL` 是否成功

**调试代码**：
```typescript
useEffect(() => {
  console.log("[debug] connections:", connections);
  const urls = getConnectedImageInputs(excalidrawApi, elementId, connections);
  console.log("[debug] connected URLs:", urls);
  // ...
}, [connections]);
```

### 问题 2：类型错误

**常见错误**：
```
Property 'isFromConnection' does not exist on type '{ id: string; dataUrl: string; file: File; }'
```

**解决**：
- 确认 Step 1 的类型扩展已添加
- 重启 TypeScript 服务器（VS Code: Cmd+Shift+P → "Restart TS Server"）

### 问题 3：图片加载慢

**原因**：OSS 图片较大，网络延迟

**优化方案**：
```typescript
// 显示加载状态
const [loadingConnected, setLoadingConnected] = useState(false);

useEffect(() => {
  setLoadingConnected(true);
  // ... 加载逻辑
  setLoadingConnected(false);
}, [connections]);

// UI 中显示加载提示
{loadingConnected && <Spinner />}
```

---

## 🎯 交付清单

**代码修改**：
- [x] 修改 `apps/web/src/components/canvas/image-generator-panel.tsx`
  - 扩展类型定义
  - 添加导入
  - 添加 `useEffect`

**测试**：
- [ ] 类型检查通过
- [ ] Biome 检查通过
- [ ] 手动测试场景 1-4 通过
- [ ] 边界情况测试通过

**文档**：
- [x] 本实现计划（你正在读的文档）

**Git 提交**：
```bash
git add apps/web/src/components/canvas/image-generator-panel.tsx
git commit -m "feat(web): auto-display connected inputs in image generator panel

- Add useEffect to load connected images on panel open
- Extend refImages type with isFromConnection flag
- Preserve manually uploaded images alongside connected inputs

Connected images now appear as reference thumbnails immediately,
matching the UX of manually uploaded reference images.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

**计划创建时间**：2026-10-26
**预计实现时间**：1 小时（包含测试）
**风险等级**：低（单文件修改，不破坏现有功能）
**负责人**：codex

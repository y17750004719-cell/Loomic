# OpenAI 提供商 Quality 参数支持修复计划

## 问题描述

OpenAI 提供商当前**忽略** `quality` 参数，固定使用 1024 作为基准分辨率。

```typescript
// 当前实现（第 41-43 行）
const { width, height } = aspectRatioToDimensions(
  params.aspectRatio ?? "1:1",  // ← 固定 1024 基准
);
```

**用户影响**：
- 即使指定 `quality: "hd"` 或 `quality: "ultra"`
- 最终只能生成 1024 基准的图片
- 无法使用 2K/4K 高分辨率

---

## 修复方案

参考 Gemini 提供商的实现（`google-image.ts:66-70`），添加 quality 映射。

### 修改 1：添加 Quality 映射常量

**文件**: `apps/server/src/generation/providers/openai-image.ts`
**位置**: 第 10 行后（import 语句之后）

```typescript
// Quality to base resolution mapping
const QUALITY_TO_BASE_SIZE: Record<string, number> = {
  standard: 1024, // 1K
  hd: 2048,       // 2K
  ultra: 4096,    // 4K
};
```

### 修改 2：导入 ImageQuality 类型

**文件**: `apps/server/src/generation/providers/openai-image.ts:3-8`

```typescript
import type {
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ModelInfo,
  ImageQuality,  // ← 新增
} from "../types.js";
```

### 修改 3：使用 quality 参数计算尺寸

**文件**: `apps/server/src/generation/providers/openai-image.ts:40-44`

**当前代码**：
```typescript
async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
  const { width, height } = aspectRatioToDimensions(
    params.aspectRatio ?? "1:1",
  );
  const size = `${width}x${height}`;
```

**修改为**：
```typescript
async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
  // 根据 quality 参数选择基准分辨率
  const baseSize = QUALITY_TO_BASE_SIZE[params.quality ?? "hd"];
  const { width, height } = aspectRatioToDimensions(
    params.aspectRatio ?? "1:1",
    baseSize,
  );
  const size = `${width}x${height}`;
```

---

## 修改总结

| 文件 | 行数 | 修改内容 |
|------|------|----------|
| `openai-image.ts:3-8` | +1 | 导入 `ImageQuality` 类型 |
| `openai-image.ts:10` | +6 | 添加 `QUALITY_TO_BASE_SIZE` 常量 |
| `openai-image.ts:40-44` | +3 | 读取 `params.quality` 并传递给 `aspectRatioToDimensions` |

**总计**: +10 行

---

## 预期效果

### 修复前
```typescript
// 用户请求：quality="ultra", aspectRatio="16:9"
aspectRatioToDimensions("16:9")  // 默认 baseSize=1024
// 输出: { width: 1024, height: 576 }  ← 固定 1K
```

### 修复后
```typescript
// 用户请求：quality="ultra", aspectRatio="16:9"
baseSize = QUALITY_TO_BASE_SIZE["ultra"]  // = 4096
aspectRatioToDimensions("16:9", 4096)
// 输出: { width: 4096, height: 2304 }  ← 正确 4K
```

### 分辨率对照表

| Quality | Base | 1:1 | 16:9 | 9:16 |
|---------|------|-----|------|------|
| standard | 1024 | 1024×1024 | 1024×576 | 576×1024 |
| hd | 2048 | 2048×2048 | 2048×1152 | 1152×2048 |
| ultra | 4096 | 4096×4096 | 4096×2304 | 2304×4096 |

---

## 验证步骤

### 1. 类型检查
```bash
cd /Volumes/ZO/Loomic
npx tsc --noEmit -p apps/server/tsconfig.json 2>&1 | grep openai-image
```

**预期**: 无类型错误

### 2. 单元测试（如有）
```bash
cd apps/server
pnpm test openai-image
```

### 3. 集成测试
```bash
# 启动服务
cd /Volumes/ZO/Loomic
supabase start
cd apps/server && pnpm dev

# 在聊天中测试
# 1. "用 DALL-E 生成一张猫的图片"（默认 2K）
# 2. "用 DALL-E 生成一张猫的图片，standard 质量"（1K）
# 3. "用 DALL-E 生成一张猫的图片，ultra 质量"（4K）
```

### 4. 检查日志
```bash
# 服务端日志应显示正确的尺寸
# 例: [openai] Generating image with size: 4096x4096
```

### 5. 验证返回数据
```typescript
// 检查 GeneratedImage.width/height
{
  url: "...",
  mimeType: "image/png",
  width: 4096,   // ← 应为 4K
  height: 4096,
}
```

---

## 兼容性说明

### OpenAI 官方 API
- DALL-E 3: 支持 1024×1024, 1792×1024, 1024×1792
- **不支持 2K/4K**：API 会返回错误

**解决方案**：
1. 如果是官方 OpenAI API，保持当前 1024 基准
2. 如果是自定义 API（用户说的"我的 API 支持"），应用此修复

### 建议：添加配置开关
```typescript
constructor(
  apiKey: string,
  baseURL?: string,
  options?: {
    name?: string;
    models?: readonly ModelInfo[];
    modelMap?: Record<string, string>;
    supportsHighRes?: boolean;  // ← 新增：是否支持 2K/4K
  },
) {
  this.supportsHighRes = options?.supportsHighRes ?? false;
}

async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
  // 仅在支持时使用 quality
  const baseSize = this.supportsHighRes
    ? QUALITY_TO_BASE_SIZE[params.quality ?? "hd"]
    : 1024;  // 官方 API 兜底
}
```

---

## 回滚方案

```bash
git checkout apps/server/src/generation/providers/openai-image.ts
```

---

## 相关文件

- ✅ **已修复**：job 传递链（image-generate.ts, runtime.ts, executor）
- ⚠️ **待修复**：OpenAI 提供商（本文档）
- ✅ **无需修改**：Gemini 提供商（已正确实现）
- ❓ **待确认**：Replicate, Volces 等其他提供商

---

## 下一步

1. **确认用户的 OpenAI API 类型**：
   - 官方 API → 不应修改（API 不支持）
   - 自定义/兼容 API → 应用此修复

2. **应用修复**（如果是自定义 API）

3. **测试验证**

4. **提交代码**：
   ```bash
   git add apps/server/src/generation/providers/openai-image.ts
   git commit -m "feat(server): add quality parameter support to OpenAI image provider"
   ```

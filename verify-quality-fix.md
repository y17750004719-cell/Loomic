# Quality 参数修复验证清单

## ✅ 已完成的修改

### 1. 图片生成工具 - submitImageJob 调用
**文件**: `apps/server/src/agent/tools/image-generate.ts:191`
```typescript
quality: input.quality ?? "hd", // ← 新增
```

### 2. 图片编辑工具 - submitImageJob 调用
**文件**: `apps/server/src/agent/tools/image-edit.ts:241`
```typescript
quality: initialInput.quality ?? "hd", // ← 修改
```

### 3. Job 创建层 - payload 构建
**文件**: `apps/server/src/agent/runtime.ts:564`
```typescript
quality: input.quality, // ← 新增
```

### 4. Job Executor - payload 类型定义
**文件**: `apps/server/src/features/jobs/executors/image-generation.ts:45`
```typescript
quality?: string; // ← 新增
```

### 5. Job Executor - generateImage 调用
**文件**: `apps/server/src/features/jobs/executors/image-generation.ts:92`
```typescript
...(payload.quality
  ? { quality: payload.quality as ImageQuality }
  : { quality: "hd" }), // ← 新增，兜底默认 2K
```

### 6. 导入类型
**文件**: `apps/server/src/features/jobs/executors/image-generation.ts:6`
```typescript
import type { GeneratedImage, ImageQuality } from "../../../generation/types.js";
```

---

## 测试步骤

### 方法 1：启动服务器测试

```bash
# 1. 启动 Supabase
cd /Volumes/ZO/Loomic
supabase start

# 2. 启动服务器
cd apps/server
pnpm dev

# 3. 在聊天中测试
# - "生成一张猫的图片"（默认 2K）
# - "生成一张猫的图片，standard 质量"（1K）
# - "生成一张猫的图片，ultra 质量"（4K）
```

### 方法 2：检查数据库 Payload

```sql
-- 启动 Supabase 后执行
SELECT
  id,
  created_at,
  job_type,
  payload->>'quality' as quality,
  payload->>'model' as model,
  payload->>'aspect_ratio' as aspect_ratio
FROM background_jobs
WHERE job_type = 'image_generation'
ORDER BY created_at DESC
LIMIT 10;
```

**预期结果**：
- `quality` 列显示 "hd"（默认）或用户指定的值
- 不为 NULL

---

## 预期行为

### Gemini 模型
- **默认**（quality="hd"）→ 生成 2K 图片
- **standard** → 生成 1K 图片
- **ultra** → 生成 4K 图片

### OpenAI 模型
- 忽略 quality 参数，固定生成 1024 基准图片
- 原因：DALL-E API 不支持 2K/4K

---

## 计费验证

修复后，计费与实际输出应该一致：
- quality="standard" → 按 1K 计费 → 生成 1K 图片 ✅
- quality="hd" → 按 2K 计费 → 生成 2K 图片 ✅
- quality="ultra" → 按 4K 计费 → 生成 4K 图片 ✅

---

## 回滚方案（如果出问题）

```bash
git checkout apps/server/src/agent/tools/image-generate.ts
git checkout apps/server/src/agent/tools/image-edit.ts
git checkout apps/server/src/agent/runtime.ts
git checkout apps/server/src/features/jobs/executors/image-generation.ts
```

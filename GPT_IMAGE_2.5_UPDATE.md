# GPT-Image 2.5 分辨率更新

## 模型信息

根据 [OpenAI 官方博客](https://openai.com/index/introducing-chatgpt-images-2-5/) 和 [API易文档](https://docs.apiyi.com/en/api-capabilities/gpt-image-2/overview)，**GPT-Image 2.5** 于 **2026年9月8日** 发布，包含两个模型：

- **gpt-image-2.5-flare** - 速度优化，质量与 GPT-Image 2 相当
- **gpt-image-2.5-sunburst** - 质量优化，专为精细编辑工作设计

---

## 分辨率支持

### 预设尺寸

| 等级 | 推荐尺寸 | 宽高比 |
|------|---------|--------|
| **1K** | 1024×1024 | 1:1 (正方形) |
| | 1536×1024 | 3:2 (横版) |
| | 1024×1536 | 2:3 (竖版) |
| **2K** | 2048×2048 | 1:1 (正方形) |
| | 2048×1152 | 16:9 (横版) |
| **4K** | **3840×2160** | **16:9 (横版)** |
| | 2160×3840 | 9:16 (竖版) |

### 自定义尺寸约束

支持任意自定义尺寸，但必须满足：
- **最大边长** ≤ **3840px**（4K 限制）
- 两个维度都必须是 **16 的倍数**
- 宽高比 ≤ **3:1**
- 总像素在 **0.65MP - 8.3MP** 之间

---

## 质量等级

GPT-Image 2.5 支持 **6 个质量等级**（比 2.0 增加了 2 个）：

| 等级 | 说明 |
|------|------|
| `low` | 最快，最便宜 |
| `medium` | 平衡速度和质量 |
| `high` | 增强细节 |
| `xhigh` | **超高质量（2.5 新增）** |
| `max` | **最大质量（2.5 新增）** |
| `auto` | 模型自动选择 |

---

## 我们的实现映射

### OpenAI Provider

```typescript
const QUALITY_TO_BASE_SIZE: Record<ImageQuality, number> = {
  standard: 1024, // 1K
  hd: 2048,       // 2K (默认)
  ultra: 3840,    // 4K (最大 3840×2160)
};
```

**为什么是 3840 而不是 4096？**
- GPT-Image 2.5 API 最大边长限制为 **3840px**
- 超过此值会被 API 拒绝
- 标准 4K 分辨率为 **3840×2160**（16:9）

### 分辨率示例

| 我们的 Quality | Base | 1:1 | 16:9 | 9:16 |
|---------------|------|-----|------|------|
| standard | 1024 | 1024×1024 | 1024×576 | 576×1024 |
| **hd (默认)** | **2048** | **2048×2048** | **2048×1152** | **1152×2048** |
| ultra | 3840 | 3840×3840 | **3840×2160** | **2160×3840** |

**注意**：
- `3840×3840` 虽然满足最大边长约束，但总像素 (~14.7MP) 超出 8.3MP 限制
- 实际使用时，`ultra` + `1:1` 可能需要降级或被 API 拒绝
- **推荐**：`ultra` 搭配 `16:9` 使用（3840×2160），这是 API 官方推荐的 4K 尺寸

---

## 与 Gemini 的对比

| 提供商 | 1K | 2K | 4K 最大 |
|--------|----|----|---------|
| **OpenAI (GPT-Image 2.5)** | 1024 | 2048 | **3840** |
| **Google (Gemini)** | 1024 | 2048 | **4096** |

Gemini 支持完整的 4096，OpenAI 限制为 3840。

---

## 代码修改

**文件**: `apps/server/src/generation/providers/openai-image.ts`

```diff
-// Quality to base resolution mapping (GPT-Image series supports up to 4K)
+// Quality to base resolution mapping (GPT-Image 2.5 max: 3840×2160)
 const QUALITY_TO_BASE_SIZE: Record<ImageQuality, number> = {
   standard: 1024, // 1K
-  hd: 2048,       // 2K
-  ultra: 4096,    // 4K
+  hd: 2048,       // 2K (default)
+  ultra: 3840,    // 4K (max supported by GPT-Image 2.5)
 };
```

---

## 参考资料

- [OpenAI 官方博客 - Introducing ChatGPT Images 2.5](https://openai.com/index/introducing-chatgpt-images-2-5/)
- [API易文档 - GPT-Image-2.5 Overview](https://docs.apiyi.com/en/api-capabilities/gpt-image-2/overview)
- [Apidog - How to use the gpt-image-2.5 API](https://apidog.com/blog/gpt-image-2-5-api/)
- [glbgpt.com - GPT-Image-2.5 API Guide](https://www.glbgpt.com/hub/gpt-image-2-5-api-guide/)

---

## 测试建议

1. **标准测试**（2K，默认）：
   ```
   "生成一张猫的图片"
   → 应生成 2048×2048 或 2048×1152（取决于宽高比）
   ```

2. **Ultra 测试**（4K）：
   ```
   "生成一张猫的图片，ultra 质量，16:9"
   → 应生成 3840×2160
   ```

3. **Standard 测试**（1K）：
   ```
   "生成一张猫的图片，standard 质量"
   → 应生成 1024×1024 或 1024×576
   ```

---

## 注意事项

- 超过 2560×1440 的输出被标记为**实验性**，可能出现质量波动
- 生产环境推荐使用预设尺寸：`2048×1152`, `2048×2048`, `3840×2160`
- `ultra` + `1:1` 可能因总像素超限而失败，建议使用 `16:9`

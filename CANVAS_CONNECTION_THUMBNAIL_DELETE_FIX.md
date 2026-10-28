# 连接输入缩略图删除按钮禁用计划

## Context

当前实现中，用户可以删除来自连接的输入缩略图，但这只会移除预览图，不会影响底层连接数据。生成时 `handleGenerate` 会重新调用 `getConnectedImageInputs` 读取连接数据，导致用户以为已移除的输入仍会被使用。

这违反了"连接线是唯一真相"的数据模型原则：缩略图只是预览，连接线才是数据源。

## Solution

**禁用连接输入的删除按钮**，只允许删除手动上传的参考图。用户想移除连接输入 → 必须在画布上删除连接线。

## Implementation

### 文件：`apps/web/src/components/canvas/image-generator-panel.tsx`

**修改位置**：第 294-304 行的删除按钮

**修改前**：
```typescript
<button
  type="button"
  onClick={() =>
    setRefImages((prev) =>
      prev.filter((r) => r.id !== img.id),
    )
  }
  className="absolute -top-1 -right-1 hidden group-hover:flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground text-[8px]"
>
  x
</button>
```

**修改后**：
```typescript
{!img.isFromConnection && (
  <button
    type="button"
    onClick={() =>
      setRefImages((prev) =>
        prev.filter((r) => r.id !== img.id),
      )
    }
    className="absolute -top-1 -right-1 hidden group-hover:flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground text-[8px]"
  >
    x
  </button>
)}
```

**关键变更**：
- 用 `{!img.isFromConnection && (` 包裹删除按钮
- 只有手动上传的参考图（`isFromConnection` 为 `undefined` 或 `false`）才显示删除按钮
- 连接输入的缩略图不显示删除按钮

## Code Changes

### 完整修改代码段（第 285-308 行）

```typescript
{refImages.length > 0 && (
  <div className="flex items-center gap-1 ml-1">
    {refImages.map((img) => (
      <div key={img.id} className="relative group">
        <img
          src={img.dataUrl}
          alt="ref"
          className="h-7 w-7 rounded object-cover border border-border"
        />
        {!img.isFromConnection && (
          <button
            type="button"
            onClick={() =>
              setRefImages((prev) =>
                prev.filter((r) => r.id !== img.id),
              )
            }
            className="absolute -top-1 -right-1 hidden group-hover:flex h-3.5 w-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground text-[8px]"
          >
            x
          </button>
        )}
      </div>
    ))}
  </div>
)}
```

## Verification

### 自动化测试
1. ✅ 类型检查：`pnpm typecheck`
2. ✅ Linter：`biome check`
3. ✅ Web 测试套件：`pnpm test:web`

### 手动测试场景

#### 场景 1：连接输入缩略图无删除按钮
1. 在画布上创建猫图片 → 图片生成器的连接线
2. 点击图片生成器，打开面板
3. **预期**：连接输入的猫图缩略图悬停时**不显示"×"按钮**
4. **验证**：无法通过点击移除连接输入

#### 场景 2：手动上传参考图有删除按钮
1. 打开图片生成器面板
2. 点击 ImageUp 图标，上传本地图片
3. **预期**：手动上传的缩略图悬停时**显示"×"按钮**
4. **验证**：点击"×"可以移除该参考图

#### 场景 3：混合输入场景
1. 画布：猫图 → 图片生成器（连接输入）
2. 手动上传一张狗图片（参考图）
3. **预期**：
   - 猫图缩略图无"×"按钮
   - 狗图缩略图有"×"按钮
4. 点击"×"删除狗图
5. **验证**：狗图消失，猫图保留

#### 场景 4：生成时使用连接输入
1. 画布：猫图 → 图片生成器
2. 打开面板，确认猫图缩略图显示
3. 输入提示词："基于参考图生成一只卡通猫"
4. 点击生成
5. **预期**：生成的图片参考了猫图（风格/构图相似）
6. **验证**：检查生成请求的 `inputImages` 包含猫图 URL

## Edge Cases

### Case 1：连接变化时缩略图自动更新
- **触发**：画布上删除连接线
- **预期**：面板中对应的缩略图立即消失
- **实现**：已由 `useEffect([connections, ...])` 保证

### Case 2：无连接时不显示任何连接缩略图
- **触发**：打开未连接的图片生成器
- **预期**：只能手动上传参考图
- **实现**：已由 `getConnectedImageInputs` 返回空数组保证

### Case 3：多个连接输入
- **触发**：多张图片连接到同一生成器
- **预期**：所有连接输入都无删除按钮
- **实现**：`map` 遍历，每个 `img.isFromConnection` 都会被检查

## Rationale

### 为什么不用"记录隐藏的连接"方案

**方案 B**（被否决）：
- 新增 `hiddenConnectionIds: Set<string>` state
- 删除缩略图时记录源元素 ID
- `getConnectedImageInputs` 过滤已隐藏的连接

**问题**：
1. **数据一致性**：UI state 与连接数据模型分离，容易不同步
2. **复杂度高**：需要维护额外的隐藏状态，增加 20+ 行代码
3. **语义混乱**：用户删除了缩略图但连接线仍在，违反直觉

### 为什么方案 A 更好

1. **语义清晰**：连接线是唯一真相，缩略图只是预览
2. **代码最简**：只需包裹一个条件，5 行代码
3. **用户体验一致**：想移除输入 → 删除连接线（在画布上可见、可撤销）
4. **无状态冲突**：不引入额外的 state，不会与数据模型不一致

## Impact

### 用户体验变化
- **之前**：可以删除连接输入的缩略图（误导性操作）
- **之后**：连接输入缩略图只读，必须在画布上删除连接线

### 代码改动量
- **修改文件**：1 个（`image-generator-panel.tsx`）
- **修改行数**：5 行（包裹条件）
- **新增代码**：0 行
- **删除代码**：0 行

## Risks

### 风险等级：低

1. **UI 破坏性**：无（只是隐藏按钮，不改变布局）
2. **功能回归**：无（只限制了一个无效操作）
3. **类型安全**：无风险（`isFromConnection` 已在类型中定义）

### 回滚策略
删除包裹条件 `{!img.isFromConnection && (`，恢复原代码即可。

## Timeline

- **预计实现时间**：5 分钟
- **测试时间**：10 分钟（4 个手动场景）
- **总工作量**：15 分钟

## Deliverables

1. ✅ 修改 `image-generator-panel.tsx` 第 294 行
2. ✅ 通过所有自动化测试
3. ✅ 完成 4 个手动测试场景
4. ✅ 提交 git commit：
   ```
   fix(web): disable delete button for connection input thumbnails

   Connection inputs are derived from canvas connections, so the delete
   button should not appear. Users must delete the connection line on
   canvas to remove the input.

   - Wrap delete button with {!img.isFromConnection && (
   - Manual uploads still show delete button
   - Aligns UI with "connection lines are source of truth" principle
   ```

## References

- 原实现代码：[image-generator-panel.tsx:285-308](apps/web/src/components/canvas/image-generator-panel.tsx:285)
- 连接输入加载逻辑：[image-generator-panel.tsx:93-142](apps/web/src/components/canvas/image-generator-panel.tsx:93)
- 生成时使用连接输入：[use-image-generator-panel.ts:155-161](apps/web/src/hooks/use-image-generator-panel.ts:155)
- 相关计划文档：`CANVAS_CONNECTION_INPUT_DISPLAY_PLAN.md`

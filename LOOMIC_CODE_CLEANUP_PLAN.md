# Loomic 项目旧代码清理计划

## Context

**背景**：Loomic 项目已在 2024-10-25 完成从 React Flow 独立节点视图到 SVG 叠加层连接系统的迁移。当前实现使用 `canvas-connections.ts` + SVG 叠加层方案，旧的独立节点视图代码（基于 `@xyflow/react`）已从源码中移除。

**问题**：虽然源码已清理完成，但编译产物（`packages/shared/dist/` 目录）中仍残留孤立的 `node-types.*` 文件，`node_modules` 中也存在幽灵依赖 `@xyflow/react` 包。

**目标**：完全清理残留文件，确保项目代码库干净，构建产物正确，依赖精简。

---

## 清理范围

### 1. 必须删除的编译产物

**文件列表**：
```
packages/shared/dist/node-types.js
packages/shared/dist/node-types.d.ts
packages/shared/dist/node-types.js.map
packages/shared/dist/node-types.d.ts.map
```

**原因**：
- 这些文件在 2024-10-25 22:12 生成
- 对应的源文件 `packages/shared/src/node-types.ts` 已被删除
- `packages/shared/dist/index.js` 和 `index.d.ts` 均未导出 node-types
- 这些文件是无法访问的死代码

### 2. 清理幽灵依赖（pnpm）

**目标**：移除 `node_modules` 中残留的 `@xyflow/react` 和 `@xyflow/system` 包。

**验证结果**：
- 已确认所有 `package.json` 中无 `@xyflow` 依赖
- 这些包可能来自旧的 `pnpm-lock.yaml` 残留

### 3. 清理构建缓存（可选）

**目标**：清理 `.turbo/cache` 中与 node-types 相关的缓存记录。

**说明**：不影响功能，但清理可避免混淆。

### 4. 保留文档（记录历史）

**保留文件**：
```
CANVAS_CONNECTION_PLAN.md
CANVAS_CONNECTION_PLAN_IMPROVEMENTS.md
CANVAS_CONNECTION_REFACTOR_PLAN.md
CANVAS_CONNECTION_MIGRATION_PLAN.md
CANVAS_CONNECTION_INPUT_DISPLAY_PLAN.md
CANVAS_CONNECTION_THUMBNAIL_DELETE_FIX.md
```

**说明**：这些文档记录了从 React Flow 到 SVG 叠加层的技术决策过程，包含 Phase 0 清理计划的执行历史，建议保留作为项目演进记录。

---

## 实施步骤

### Step 1: 删除 dist 中的 node-types 文件

删除孤立的编译产物：

```bash
rm -f packages/shared/dist/node-types.js
rm -f packages/shared/dist/node-types.d.ts
rm -f packages/shared/dist/node-types.js.map
rm -f packages/shared/dist/node-types.d.ts.map
```

**验证**：
```bash
ls packages/shared/dist/node-types* 2>/dev/null
```
应输出：`No such file or directory`

### Step 2: 清理 pnpm 依赖

**检查当前依赖**：
```bash
pnpm list @xyflow/react @xyflow/system --depth=0
```

**清理并重装**：
```bash
rm -rf node_modules
rm -f pnpm-lock.yaml
pnpm install
```

**验证**：
```bash
pnpm list @xyflow/react @xyflow/system --depth=0
```
应显示：未安装或包未找到

### Step 3: 重新构建项目

**构建 shared 包**：
```bash
cd packages/shared
pnpm build
cd ../..
```

**验证 dist 内容**：
```bash
ls -lh packages/shared/dist/
```

应只包含：
- `index.js`, `index.d.ts`, `index.js.map`, `index.d.ts.map`
- `canvas-connections.js`, `canvas-connections.d.ts`, `canvas-connections.js.map`, `canvas-connections.d.ts.map`
- `contracts.js`, `contracts.d.ts`, `contracts.js.map`, `contracts.d.ts.map`

**不应包含** `node-types.*` 文件

**完整项目构建**：
```bash
pnpm build
```

### Step 4: 清理 Turbo 缓存（可选）

```bash
rm -rf .turbo/cache
```

**说明**：清理后首次构建会稍慢（无缓存），但后续构建会重建缓存。

### Step 5: 运行测试验证

**类型检查**：
```bash
pnpm typecheck
```

**单元测试**：
```bash
pnpm test
```

**预期结果**：
- 类型检查通过（无 node-types 相关错误）
- 测试通过（shared: 101, web: 255/256, server: 405）

---

## 验证清单

### 编译产物验证
- [ ] `packages/shared/dist/` 目录不含 `node-types.*` 文件
- [ ] `packages/shared/dist/index.js` 正确导出 `canvas-connections` 和 `contracts`
- [ ] `packages/shared/dist/index.d.ts` 类型定义正确
- [ ] TypeScript 编译无错误

### 依赖验证
- [ ] `pnpm list @xyflow/react` 显示未安装
- [ ] `pnpm list @xyflow/system` 显示未安装
- [ ] `node_modules/.pnpm/` 中无 `@xyflow` 相关目录

### 功能验证
- [ ] 项目构建成功（`pnpm build`）
- [ ] 类型检查通过（`pnpm typecheck`）
- [ ] 测试通过（`pnpm test`）
- [ ] 画布连接功能正常（手动测试：创建图片组件，拖线连接）

### 源码验证（已完成）
- [x] 无 `import/from node-types` 语句
- [x] 无 `CanvasNode`、`CanvasNodeType`、`NODE_CONFIGS` 等旧类型使用
- [x] 当前实现使用 [canvas-connections.ts](packages/shared/src/canvas-connections.ts) + SVG 叠加层
- [x] 连接数据存储在画布级别的 `connections` 字段

---

## 风险评估

**零风险操作**：
- **dist 文件**：编译产物，重新构建即可生成正确版本
- **node_modules**：`pnpm install` 可完全恢复
- **构建缓存**：仅影响构建速度，不影响功能

**无需代码修改**：
- 所有源文件已正确
- 仅需删除孤立的编译产物和依赖

**回退方案**：
1. 保留一份 `pnpm-lock.yaml` 备份（如需回退）
2. 所有清理操作可从 git 恢复
3. 最坏情况：重新克隆仓库并 `pnpm install`

---

## 预期结果

清理完成后：

1. **干净的构建产物**
   - `dist/` 目录仅包含当前实际使用的模块
   - 无死代码和无效导出

2. **精简的依赖**
   - 移除未使用的 `@xyflow` 包（约 2MB）
   - `node_modules` 体积减小

3. **正确的类型检查**
   - 无残留类型导致的混淆
   - IDE 自动补全准确

4. **文档完整性**
   - 保留技术决策历史记录
   - 方便后续开发者理解架构演进

---

## 关键文件

### 需要删除的文件
```
packages/shared/dist/node-types.js
packages/shared/dist/node-types.d.ts
packages/shared/dist/node-types.js.map
packages/shared/dist/node-types.d.ts.map
```

### 需要重建的文件
```
packages/shared/dist/index.js
packages/shared/dist/index.d.ts
```

### 需要验证的文件
```
packages/shared/src/index.ts
packages/shared/src/canvas-connections.ts
packages/shared/src/contracts.ts
apps/web/src/components/canvas-connection-overlay.tsx
apps/web/src/components/canvas-editor.tsx
```

---

## 工作量估算

| 步骤 | 任务 | 耗时 |
|------|------|------|
| Step 1 | 删除 dist 文件 | 2 分钟 |
| Step 2 | 清理依赖 | 3 分钟 |
| Step 3 | 重新构建 | 5 分钟 |
| Step 4 | 清理缓存（可选） | 1 分钟 |
| Step 5 | 运行测试验证 | 5 分钟 |
| **总计** | | **16 分钟（约 20 分钟）** |

---

## 当前架构说明

### 连接系统实现
- **数据模型**：[canvas-connections.ts](packages/shared/src/canvas-connections.ts)
  - `ElementConnection`：元素级连接定义
  - `CanvasConnection`：画布级连接存储（当前使用）
  - 连接验证逻辑：自连接、类型匹配、循环依赖检测

- **UI 层**：[canvas-connection-overlay.tsx](apps/web/src/components/canvas-connection-overlay.tsx)
  - SVG 叠加层渲染
  - 连接点位置计算（含旋转/缩放/平移）
  - 拖拽交互和贝塞尔曲线连线

- **集成层**：[canvas-editor.tsx](apps/web/src/components/canvas-editor.tsx)
  - 连接状态管理
  - 双向同步（Excalidraw ↔ 连接层）
  - 持久化支持

### 与旧方案的区别
| 维度 | 旧方案（已废弃） | 当前方案 |
|------|-----------------|---------|
| 技术栈 | React Flow (`@xyflow/react`) | SVG 叠加层 |
| 视图模式 | 独立节点视图 + 自由画布切换 | 单一自由画布 |
| 数据存储 | 元素级 `customData.connections` | 画布级 `content.connections` |
| Excalidraw 特性 | 切换时丢失 | 完全保留 |
| 集成复杂度 | 高（两套系统） | 低（原生集成） |

---

## 备注

1. **无功能影响**：此次清理仅移除死代码，不影响任何功能
2. **CI/CD 兼容**：清理后构建流程完全正常
3. **团队协作**：建议在清理后通知团队成员运行 `pnpm install`
4. **文档保留**：历史文档作为项目演进记录，建议保留
5. **未来迁移**：如需迁移现有画布数据，参考 [迁移脚本](apps/server/scripts/migrate-connections-to-canvas-level.ts)

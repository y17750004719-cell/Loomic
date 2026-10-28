# Loomic 画布连接系统改造计划

## 📋 项目背景

**当前问题**：
- 连接数据存储在元素级（`element.customData.connections`）
- 与参考项目 Toonflow-app 和 Infinite-Canvas 的设计不一致
- 两个参考项目都使用**画布级顶层数组**存储连接

**改造目标**：
- ✅ 改为画布级存储（`content.connections` 数组）
- ✅ 与 Toonflow-app 和 Infinite-Canvas 保持一致的架构
- ✅ 保留现有的 SVG 叠加层实现
- ✅ 保持数据持久化和自动保存机制

---

## 🎯 核心改造内容

### 对比：元素级 vs 画布级

| 维度 | 元素级（当前） | 画布级（目标） |
|------|--------------|--------------|
| 存储位置 | `element.customData.connections` | `content.connections[]` |
| 查询效率 | 需遍历所有元素 | 直接访问数组 |
| 删除清理 | 可能留悬空引用 | 集中清理 |
| 撤销/重做 | 依赖 Excalidraw 栈 | 需独立实现 |
| 数据导出 | 需要 `getCanvasConnections()` 提取 | 直接序列化 |
| 与参考项目一致性 | ❌ 不一致 | ✅ 一致 |

---

## 📂 数据结构设计

### 目标数据模型

```typescript
// packages/shared/src/contracts.ts

export interface CanvasConnection {
  id: string                    // 连接 ID
  type: 'connection'            // 类型标识（与现有保持一致）
  fromNodeId: string            // 源节点 ID（保持 'node-' 前缀）
  fromPortId: string            // 源端口 ID
  toNodeId: string              // 目标节点 ID
  toPortId: string              // 目标端口 ID
  dataType: 'image' | 'video' | 'text'  // 数据类型
  points: [number, number][]    // 连接线路径点（可选，用于自定义路径）
}

// 画布内容结构
export interface CanvasContent {
  elements: ExcalidrawElement[]       // Excalidraw 元素
  appState: ExcalidrawAppState        // 画布状态
  files: Record<string, any>          // 文件数据
  connections: CanvasConnection[]     // 连接数组（新增）
  nodes?: CanvasNode[]                // 节点数据（现有）
}
```

### 与参考项目的对比

**Toonflow-app**:
```typescript
{
  nodes: Node[],
  edges: Edge[],  // 等价于 connections
  viewport: ViewportTransform
}
```

**Infinite-Canvas**:
```javascript
{
  connections: [
    { from: 'node1', to: 'node2', kind: 'flow' }
  ]
}
```

**Loomic（改造后）**:
```typescript
{
  elements: ExcalidrawElement[],
  connections: CanvasConnection[],  // 顶层数组
  nodes: CanvasNode[]
}
```

---

## 🔧 改造步骤

### Phase 1: 数据模型更新（1小时）

**目标**：更新类型定义，支持画布级 connections

**文件**：`packages/shared/src/contracts.ts`

**改动**：
1. 确认 `CanvasConnection` 接口完整性
2. 更新 `CanvasContent` 接口，添加 `connections` 字段
3. 保持向后兼容（旧数据可能没有 connections 字段）

```typescript
export interface CanvasContent {
  elements: ExcalidrawElement[]
  appState: any
  files: Record<string, any>
  connections?: CanvasConnection[]  // 可选，向后兼容
  nodes?: CanvasNode[]
}
```

**验证**：
- TypeScript 编译通过
- 无类型错误

---

### Phase 2: 前端状态管理改造（3小时）

**目标**：修改前端组件，从画布级读取和修改 connections

#### 2.1 修改 canvas-editor.tsx

**文件**：`apps/web/src/components/canvas-editor.tsx`

**当前实现**：
```typescript
// 从元素 customData 提取连接
const connections = getCanvasConnections(elements)
```

**改为**：
```typescript
// 直接从 content.connections 读取
const [connections, setConnections] = useState<CanvasConnection[]>([])

// 初始化时加载
useEffect(() => {
  if (initialContent?.connections) {
    setConnections(initialContent.connections)
  }
}, [initialContent])
```

**改动点**：
1. 移除 `getCanvasConnections()` 调用
2. 直接管理 `connections` 状态
3. 更新 `handleConnectionCreate` 回调
4. 更新 `handleConnectionDelete` 回调

#### 2.2 修改连接创建逻辑

**当前**：
```typescript
const handleConnectionCreate = (conn: Omit<CanvasConnection, 'id'>) => {
  // 写入元素 customData
}
```

**改为**：
```typescript
const handleConnectionCreate = (conn: Omit<CanvasConnection, 'id'>) => {
  const newConnection: CanvasConnection = {
    ...conn,
    id: `connection-${crypto.randomUUID()}`
  }
  setConnections(prev => [...prev, newConnection])
}

const handleConnectionDelete = (connId: string) => {
  setConnections(prev => prev.filter(c => c.id !== connId))
}
```

#### 2.3 修改 canvas-connection-overlay.tsx

**文件**：`apps/web/src/components/canvas-connection-overlay.tsx`

**改动**：
- 保持组件接口不变（已经接收 `connections` prop）
- 确认不依赖元素的 `customData.connections`

**验证**：
- 检查所有 connections 相关逻辑
- 确保只从 prop 读取，不读取 customData

---

### Phase 3: 数据持久化改造（2小时）

**目标**：修改保存和加载逻辑，支持画布级 connections

#### 3.1 修改 use-canvas-persistence.ts

**文件**：`apps/web/src/hooks/use-canvas-persistence.ts`

**当前保存逻辑**：
```typescript
const content = {
  elements: elements.filter(el => !el.isDeleted),
  appState: { /* ... */ },
  files: { /* ... */ },
  nodes: graphRef.current.nodes,
  connections: graphRef.current.connections  // 已经有了！
}
```

**检查**：
- ✅ 当前代码已经在顶层保存 `connections`
- ✅ 保存逻辑无需修改

**需要修改**：
- 移除从 `customData` 提取 connections 的逻辑（如果有）
- 确保直接从状态保存

#### 3.2 修改加载逻辑

**当前**：
```typescript
const { data } = await getCanvasQuery(id)
const content = data.content

// 可能需要从 customData 提取
```

**改为**：
```typescript
const { data } = await getCanvasQuery(id)
const content = data.content

// 直接使用 content.connections
setConnections(content.connections || [])
```

**验证**：
- 保存后刷新页面
- connections 正确加载
- 连接线正确渲染

---

### Phase 4: 服务端改造（2小时）

**目标**：确保服务端正确存储和返回画布级 connections

#### 4.1 检查 canvas-service.ts

**文件**：`apps/server/src/features/canvas/canvas-service.ts`

**检查点**：
1. `saveCanvas()` 是否正确保存 `content.connections`
2. `getCanvas()` 是否正确返回 `content.connections`
3. 是否有从 `customData` 提取 connections 的逻辑需要移除

**可能的改动**：
```typescript
// 移除这样的代码（如果存在）
function extractConnectionsFromElements(elements) {
  // 从 customData 提取...
}

// 移除这样的代码（如果存在）
function injectConnectionsToElements(elements, connections) {
  // 写入 customData...
}
```

#### 4.2 数据库 Schema 检查

**文件**：检查 Supabase schema

**确认**：
- `canvas` 表的 `content` 字段是 JSONB
- 可以存储任意 JSON 结构
- 无需修改 Schema

**验证**：
```sql
-- 检查现有数据
SELECT id, content->'connections' as connections
FROM canvas
WHERE project_id = 'xxx'
LIMIT 5;
```

---

### Phase 5: 清理废弃代码（1小时）

**目标**：移除所有元素级 connections 相关代码

#### 5.1 清理工具函数

**可能需要移除的函数**：
- `getCanvasConnections(elements)` - 从元素提取连接
- `setElementConnection(element, conn)` - 写入元素
- `getElementConnections(element)` - 读取元素连接

**保留的函数**：
- `getCanvasConnectionError(conn, nodes)` - 连接验证（仍然需要）
- `validateConnection()` - 验证逻辑（仍然需要）

#### 5.2 清理类型定义

**检查并移除**：
- `CanvasElementCustomData` 中的 `connections` 字段（如果有）
- 元素级连接相关的类型

---

### Phase 6: 迁移现有数据（2小时）

**目标**：将现有的元素级连接数据迁移到画布级

#### 6.1 编写迁移脚本

**新建文件**：`scripts/migrate-connections-to-canvas-level.ts`

```typescript
import { createClient } from '@supabase/supabase-js'

async function migrateConnections() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  // 1. 查询所有画布
  const { data: canvases } = await supabase
    .from('canvas')
    .select('id, content')
    .not('content', 'is', null)

  let migratedCount = 0
  let skippedCount = 0

  for (const canvas of canvases || []) {
    try {
      const content = canvas.content as any

      // 2. 检查是否已经是画布级
      if (content.connections && Array.isArray(content.connections)) {
        console.log(`Canvas ${canvas.id} already migrated`)
        skippedCount++
        continue
      }

      // 3. 从元素 customData 提取连接
      const connections: any[] = []

      for (const element of content.elements || []) {
        if (element.customData?.connections) {
          connections.push(...element.customData.connections)
        }
      }

      // 4. 去重（根据 id）
      const uniqueConnections = Array.from(
        new Map(connections.map(c => [c.id, c])).values()
      )

      // 5. 更新画布
      const newContent = {
        ...content,
        connections: uniqueConnections
      }

      // 6. 清理元素中的 connections（可选）
      if (content.elements) {
        newContent.elements = content.elements.map((el: any) => {
          if (el.customData?.connections) {
            const { connections, ...restCustomData } = el.customData
            return { ...el, customData: restCustomData }
          }
          return el
        })
      }

      // 7. 保存
      const { error } = await supabase
        .from('canvas')
        .update({ content: newContent })
        .eq('id', canvas.id)

      if (error) {
        console.error(`Failed to migrate canvas ${canvas.id}:`, error)
      } else {
        console.log(`Migrated canvas ${canvas.id}: ${uniqueConnections.length} connections`)
        migratedCount++
      }
    } catch (error) {
      console.error(`Error processing canvas ${canvas.id}:`, error)
    }
  }

  console.log(`\nMigration complete:`)
  console.log(`- Migrated: ${migratedCount}`)
  console.log(`- Skipped: ${skippedCount}`)
}

migrateConnections()
```

#### 6.2 运行迁移

```bash
# 测试模式（先在一个画布上测试）
CANVAS_ID=xxx npm run migrate:connections

# 全量迁移
npm run migrate:connections
```

**验证**：
- 迁移前后 connections 数量一致
- 迁移后连接线正确显示
- 没有数据丢失

---

### Phase 7: 测试与验证（2小时）

#### 7.1 功能测试

**测试场景**：
1. ✅ 创建新连接
   - 拖线连接两个元素
   - 检查 connections 数组是否更新

2. ✅ 删除连接
   - 删除连接线
   - 检查 connections 数组是否移除

3. ✅ 删除元素
   - 删除有连接的元素
   - 检查相关连接是否自动清理

4. ✅ 保存和加载
   - 创建连接后保存
   - 刷新页面
   - 检查连接是否正确恢复

5. ✅ 移动元素
   - 移动有连接的元素
   - 检查连接线是否跟随

6. ✅ 缩放和平移
   - 缩放画布
   - 平移画布
   - 检查连接点位置是否正确

#### 7.2 数据一致性测试

**测试**：
```typescript
// 检查 connections 数组中的所有引用是否有效
function validateConnections(elements, connections) {
  const elementIds = new Set(elements.map(el => el.id))

  for (const conn of connections) {
    const fromId = conn.fromNodeId.replace('node-', '')
    const toId = conn.toNodeId.replace('node-', '')

    if (!elementIds.has(fromId)) {
      console.error(`Invalid connection: fromNodeId ${fromId} not found`)
    }
    if (!elementIds.has(toId)) {
      console.error(`Invalid connection: toNodeId ${toId} not found`)
    }
  }
}
```

#### 7.3 性能测试

**测试场景**：
- 100+ 元素，50+ 连接
- 缩放和平移响应速度
- 保存和加载时间

**预期**：
- 渲染流畅（60fps）
- 保存 < 1s
- 加载 < 2s

---

## 📦 关键文件清单

### 需要修改的文件

| 文件路径 | 改动类型 | 预估工作量 |
|---------|---------|----------|
| `packages/shared/src/contracts.ts` | 类型定义更新 | 30分钟 |
| `apps/web/src/components/canvas-editor.tsx` | 状态管理改造 | 2小时 |
| `apps/web/src/components/canvas-connection-overlay.tsx` | 检查和验证 | 30分钟 |
| `apps/web/src/hooks/use-canvas-persistence.ts` | 保存/加载逻辑 | 1小时 |
| `apps/server/src/features/canvas/canvas-service.ts` | 服务端逻辑 | 1小时 |
| `scripts/migrate-connections-to-canvas-level.ts` | 数据迁移脚本 | 2小时 |

### 可能需要移除的文件/函数

- `getCanvasConnections()` 工具函数（如果独立存在）
- 元素级 connections 相关的辅助函数

---

## ⏱️ 工作量评估

| 阶段 | 任务 | 预估工时 |
|------|------|---------|
| Phase 1 | 数据模型更新 | 1h |
| Phase 2 | 前端状态管理改造 | 3h |
| Phase 3 | 数据持久化改造 | 2h |
| Phase 4 | 服务端改造 | 2h |
| Phase 5 | 清理废弃代码 | 1h |
| Phase 6 | 迁移现有数据 | 2h |
| Phase 7 | 测试与验证 | 2h |
| **总计** | | **13h (约2个工作日)** |

---

## 🚨 风险与缓解

### 风险 1：现有数据丢失

**缓解措施**：
- ✅ 在迁移前备份数据库
- ✅ 先在测试环境运行迁移脚本
- ✅ 迁移脚本支持回滚

### 风险 2：破坏现有功能

**缓解措施**：
- ✅ 保持 API 接口不变
- ✅ 向后兼容（同时支持新旧数据格式）
- ✅ 完整的回归测试

### 风险 3：撤销/重做失效

**说明**：
- 画布级 connections 不在 Excalidraw 的撤销栈中
- 需要实现独立的撤销逻辑

**缓解措施**：
- Phase 1 实现简单版本：只保存当前状态，不支持撤销
- Phase 2 实现完整撤销栈（如果需要）

---

## 🎯 成功标准

改造完成后，需要满足以下条件：

1. ✅ **数据结构一致**：connections 存储在 `content.connections` 数组中
2. ✅ **功能完整**：所有现有连接功能正常工作
3. ✅ **数据迁移**：现有数据成功迁移到新格式
4. ✅ **性能良好**：与改造前性能持平或更好
5. ✅ **测试通过**：所有功能测试和数据一致性测试通过
6. ✅ **向后兼容**：能够处理旧格式数据（如果需要）

---

## 📝 实施检查清单

- [ ] Phase 1: 数据模型更新完成
- [ ] Phase 2: 前端状态管理改造完成
- [ ] Phase 3: 数据持久化改造完成
- [ ] Phase 4: 服务端改造完成
- [ ] Phase 5: 废弃代码清理完成
- [ ] Phase 6: 数据迁移脚本编写并测试
- [ ] Phase 7: 完整功能测试通过
- [ ] 性能测试通过
- [ ] 代码审查通过
- [ ] 部署到生产环境
- [ ] 监控数据正常

---

## 🔄 回滚计划

如果改造失败，需要回滚：

1. **代码回滚**：
   ```bash
   git revert <commit-hash>
   git push
   ```

2. **数据库回滚**（如果已运行迁移）：
   ```typescript
   // 恢复元素级存储
   function rollbackMigration() {
     // 从 content.connections 复制回 customData
   }
   ```

3. **验证回滚**：
   - 所有连接功能正常
   - 数据完整性检查通过

---

## 📚 参考资料

### 参考项目实现

1. **Toonflow-app**
   - 文件：`apps/web/src/pages/workspace/panels/canvas/index.vue`
   - 数据结构：`{ nodes, edges, viewport }`
   - 保存逻辑：`writeJson(fileName, { nodes, edges, viewport })`

2. **Infinite-Canvas**
   - 文件：`static/js/smart-canvas.js`
   - 数据结构：`canvas.connections = [{ from, to, kind }]`
   - 操作：`canvas.connections.push(...)` / `.filter(...)`

### 相关文档

- [Excalidraw customData 文档](https://docs.excalidraw.com/)
- [React Flow 数据模型](https://reactflow.dev/)
- [Supabase JSONB 操作](https://supabase.com/docs/guides/database/json)

---

## 🤝 协作说明

**给 codex 的说明**：

1. **按顺序执行**：严格按照 Phase 1 → Phase 7 的顺序执行
2. **每个 Phase 完成后**：
   - 运行相关测试
   - 提交一个独立的 commit
   - 更新检查清单
3. **遇到问题时**：
   - 停止当前 Phase
   - 记录问题和上下文
   - 寻求人工确认后再继续
4. **代码风格**：
   - 遵循项目现有的代码风格
   - 添加必要的注释
   - 保持类型安全

---

**计划创建时间**：2026-10-26
**预计完成时间**：2个工作日
**优先级**：高
**负责人**：codex

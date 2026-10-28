# 画布组件连接系统实现方案

## Context

**用户需求**: 在现有 Excalidraw 自由画布上,给组件(生图组件、视频组件)添加输入/输出连接点,支持拖线连接传递数据。

**关键理解**:
- ❌ 不是创建独立的 React Flow 节点视图
- ❌ 不需要视图切换按钮
- ✅ 在现有 Excalidraw 画布上增强组件,添加连接点
- ✅ 保持 Excalidraw 的所有交互特性(拖拽、缩放、旋转、撤销等)
- ✅ 连接点随组件移动、缩放、旋转
- ✅ 支持从输出点拖线到输入点,创建连接
- ✅ 数据可以从一个组件流向另一个组件

**参考项目**:
- Toonflow-app: Vue + Vue Flow (独立节点系统,不适用)
- Infinite-Canvas: 纯手写,SVG 叠加层实现连接(适用)

---

## Phase 0: 清理错误代码(2小时)

**目标**: 移除 codex 错误理解需求后添加的 React Flow 相关代码

### 0.1 删除新增的错误文件

```bash
# 删除 React Flow 节点层相关文件
rm -f apps/web/src/components/canvas-node-layer.tsx
rm -f apps/web/test/canvas-node-layer.test.tsx

# 删除错误的类型定义
rm -f packages/shared/src/node-types.ts
rm -f packages/shared/src/node-types.test.ts

# 删除错误的执行引擎
rm -f apps/server/src/features/canvas/canvas-execution-engine.ts
rm -f apps/server/src/features/canvas/canvas-execution-engine.test.ts
rm -f apps/server/src/agent/tools/execute-canvas-dataflow.ts
```

### 0.2 撤销错误的修改

**恢复以下文件到原始状态**:
```bash
git restore apps/web/src/components/canvas-editor.tsx
git restore apps/web/src/hooks/use-canvas-persistence.ts
git restore apps/web/src/components/canvas-tool-menu.tsx
git restore apps/web/src/app/canvas/page.tsx
git restore apps/web/test/canvas-editor.test.tsx
git restore apps/server/src/features/canvas/canvas-service.test.ts
git restore apps/server/src/features/canvas/canvas-element-writer.ts
git restore apps/server/src/features/canvas/type-guards.ts
git restore apps/server/src/features/canvas/types.ts
git restore apps/server/src/agent/tools/index.ts
git restore apps/web/src/lib/server-api.ts
git restore packages/shared/src/contracts.ts
git restore packages/shared/src/index.ts
git restore packages/shared/src/tool-permissions.ts
```

### 0.3 移除错误的依赖

**修改文件**: `apps/web/package.json`

删除 `@xyflow/react` 依赖:
```bash
pnpm remove @xyflow/react
```

**修改文件**: `packages/shared/package.json`

如果有任何 React Flow 相关依赖,也需要删除。

### 0.4 验证清理

```bash
# 确认所有 React Flow 引用已移除
grep -r "xyflow\|ReactFlow\|@xyflow" apps/web/src apps/server/src packages/shared/src 2>/dev/null

# 应该返回空结果

# 类型检查通过
pnpm typecheck
```

---

## 技术方案: SVG 叠加层 + Excalidraw customData

### 架构设计

```
┌─────────────────────────────────────────┐
│     Excalidraw 画布(底层)                │
│  - 图片组件(image element)              │
│  - 视频组件(embeddable element)         │
│  - 自由绘制、拖拽、缩放、旋转等           │
└─────────────────────────────────────────┘
              ▲
              │ 监听元素位置/尺寸变化
              │
┌─────────────────────────────────────────┐
│    SVG 连接层(叠加 - 新增)               │
│  - 在组件边界渲染连接点(小圆点)          │
│  - 连接点位置实时同步组件坐标             │
│  - 拖线交互(输出点→输入点)               │
│  - 连接线渲染(贝塞尔曲线)                │
│  - 考虑缩放、平移、旋转                  │
└─────────────────────────────────────────┘
              ▲
              │
┌─────────────────────────────────────────┐
│    Excalidraw customData 扩展            │
│  element.customData = {                 │
│    ...existing,                         │
│    connectionEnabled: true,             │
│    inputPort: { type: 'image' },       │
│    outputPort: { type: 'image' }       │
│  }                                      │
│                                         │
│  画布级连接数据:                         │
│  content.connections = [                │
│    { id, from, to, type }              │
│  ]                                      │
└─────────────────────────────────────────┘
```

### 关键技术点

**1. 连接点位置计算**
```typescript
// 输入点: 元素左侧中心
const inputPos = {
  x: element.x,
  y: element.y + element.height / 2
}

// 输出点: 元素右侧中心
const outputPos = {
  x: element.x + element.width,
  y: element.y + element.height / 2
}

// 考虑旋转
if (element.angle !== 0) {
  const center = {
    x: element.x + element.width / 2,
    y: element.y + element.height / 2
  }
  // 应用旋转矩阵
  const rotated = rotatePoint(inputPos, center, element.angle)
}

// 考虑缩放和平移(Excalidraw 的 viewTransform)
const screenPos = {
  x: (canvasPos.x + scrollX) * zoom,
  y: (canvasPos.y + scrollY) * zoom
}
```

**2. 事件冲突处理**
- 连接点区域: `pointerEvents: all` (可交互)
- SVG 其他区域: `pointerEvents: none` (让 Excalidraw 处理)
- 拖拽连接点时,阻止事件冒泡到 Excalidraw

**3. 数据存储**
```typescript
// 在画布 content 顶层存储连接关系
interface CanvasContent {
  elements: ExcalidrawElement[]
  appState: AppState
  files: Record<string, File>
  connections?: ElementConnection[]  // 新增
}

interface ElementConnection {
  id: string
  fromElementId: string
  toElementId: string
  dataType: 'image' | 'video' | 'text'
}
```

---

## 实施步骤

### Phase 1: 数据模型扩展(2小时)

**目标**: 在 Excalidraw 元素上添加连接支持

**新建文件**: `packages/shared/src/canvas-connections.ts`

```typescript
// 连接点定义
export interface ConnectionPort {
  type: 'input' | 'output'
  dataType: 'image' | 'video' | 'text'
}

// 连接关系
export interface ElementConnection {
  id: string
  fromElementId: string
  toElementId: string
  dataType: 'image' | 'video' | 'text'
}

// 扩展 Excalidraw 元素的 customData
export interface ConnectionCustomData {
  connectionEnabled?: boolean
  inputPort?: ConnectionPort
  outputPort?: ConnectionPort
}
```

**修改文件**: `packages/shared/src/contracts.ts`

```typescript
// 导出连接类型
export type {
  ConnectionPort,
  ElementConnection,
  ConnectionCustomData
} from './canvas-connections'
```

**验证**: TypeScript 编译通过

---

### Phase 2: SVG 连接层组件(8小时)

**新建文件**: `apps/web/src/components/canvas-connection-overlay.tsx`

**功能**:
1. 监听 Excalidraw 元素变化
2. 计算连接点位置(考虑缩放、平移、旋转)
3. 渲染连接点(小圆圈)
4. 处理连接点拖拽
5. 渲染连接线(贝塞尔曲线)

**核心代码框架**:
```typescript
'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ElementConnection } from '@loomic/shared'

interface ConnectionOverlayProps {
  // Excalidraw 元素列表
  elements: ExcalidrawElement[]
  // 连接数据
  connections: ElementConnection[]
  // 视图变换
  appState: {
    zoom: { value: number }
    scrollX: number
    scrollY: number
  }
  // 连接创建回调
  onConnectionCreate: (conn: ElementConnection) => void
  // 连接删除回调
  onConnectionDelete: (connId: string) => void
}

export function CanvasConnectionOverlay({
  elements,
  connections,
  appState,
  onConnectionCreate,
  onConnectionDelete
}: ConnectionOverlayProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [dragging, setDragging] = useState<{
    fromElementId: string
    fromType: 'input' | 'output'
    startPoint: [number, number]
    currentPoint: [number, number]
  } | null>(null)

  // 计算元素连接点的屏幕坐标
  const getPortScreenPosition = useCallback((
    element: ExcalidrawElement,
    portType: 'input' | 'output'
  ): [number, number] => {
    const { x, y, width, height, angle } = element
    const { zoom, scrollX, scrollY } = appState

    // 1. 基础画布坐标
    let canvasX = portType === 'input' ? x : x + width
    let canvasY = y + height / 2

    // 2. 应用旋转(如果有)
    if (angle !== 0) {
      const centerX = x + width / 2
      const centerY = y + height / 2
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const dx = canvasX - centerX
      const dy = canvasY - centerY
      canvasX = centerX + dx * cos - dy * sin
      canvasY = centerY + dx * sin + dy * cos
    }

    // 3. 应用缩放和平移
    const screenX = (canvasX + scrollX) * zoom.value
    const screenY = (canvasY + scrollY) * zoom.value

    return [screenX, screenY]
  }, [appState])

  // 渲染单个连接点
  const renderPort = (
    element: ExcalidrawElement,
    portType: 'input' | 'output'
  ) => {
    const [x, y] = getPortScreenPosition(element, portType)
    const { zoom } = appState

    // 连接点颜色
    const portColor = element.customData?.outputPort?.dataType === 'image'
      ? '#4CAF50'  // 绿色
      : element.customData?.outputPort?.dataType === 'video'
      ? '#2196F3'  // 蓝色
      : '#FF9800'  // 橙色

    // 固定视觉大小(不随缩放变化)
    const radius = 8
    const strokeWidth = 2

    return (
      <circle
        key={`${element.id}-${portType}`}
        cx={x}
        cy={y}
        r={radius}
        fill={portColor}
        stroke="white"
        strokeWidth={strokeWidth}
        style={{
          cursor: portType === 'output' ? 'pointer' : 'crosshair',
          pointerEvents: 'all'  // 只有连接点可交互
        }}
        onMouseDown={(e) => {
          if (portType === 'output') {
            e.stopPropagation()
            setDragging({
              fromElementId: element.id,
              fromType: portType,
              startPoint: [x, y],
              currentPoint: [x, y]
            })
          }
        }}
      />
    )
  }

  // 渲染连接线(贝塞尔曲线)
  const renderConnection = (conn: ElementConnection) => {
    const fromEl = elements.find(el => el.id === conn.fromElementId)
    const toEl = elements.find(el => el.id === conn.toElementId)

    if (!fromEl || !toEl) return null

    const [x1, y1] = getPortScreenPosition(fromEl, 'output')
    const [x2, y2] = getPortScreenPosition(toEl, 'input')

    // 贝塞尔曲线控制点(水平方向)
    const dx = x2 - x1
    const cx1 = x1 + Math.abs(dx) / 3
    const cx2 = x2 - Math.abs(dx) / 3

    const lineColor = conn.dataType === 'image'
      ? '#4CAF50'
      : conn.dataType === 'video'
      ? '#2196F3'
      : '#FF9800'

    return (
      <g key={conn.id}>
        {/* 连接线 */}
        <path
          d={`M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`}
          fill="none"
          stroke={lineColor}
          strokeWidth={3}
          style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
          onClick={(e) => {
            e.stopPropagation()
            // 点击连接线可以删除
            if (confirm('删除此连接?')) {
              onConnectionDelete(conn.id)
            }
          }}
        />
      </g>
    )
  }

  // 处理拖拽移动
  useEffect(() => {
    if (!dragging) return

    const handleMouseMove = (e: MouseEvent) => {
      const svg = svgRef.current
      if (!svg) return

      // 获取鼠标在 SVG 坐标系中的位置
      const rect = svg.getBoundingClientRect()
      const x = e.clientX - rect.left
      const y = e.clientY - rect.top

      setDragging(prev => prev ? {
        ...prev,
        currentPoint: [x, y]
      } : null)
    }

    const handleMouseUp = (e: MouseEvent) => {
      // 检测释放位置是否在某个输入点上
      const svg = svgRef.current
      if (!svg) {
        setDragging(null)
        return
      }

      const rect = svg.getBoundingClientRect()
      const mouseX = e.clientX - rect.left
      const mouseY = e.clientY - rect.top

      // 查找鼠标位置附近的输入点
      const targetElement = elements.find(el => {
        if (!el.customData?.inputPort || el.id === dragging.fromElementId) {
          return false
        }

        const [portX, portY] = getPortScreenPosition(el, 'input')
        const distance = Math.sqrt(
          Math.pow(mouseX - portX, 2) + Math.pow(mouseY - portY, 2)
        )

        return distance < 20  // 20px 的捕捉距离
      })

      if (targetElement) {
        // 创建连接
        const fromEl = elements.find(el => el.id === dragging.fromElementId)
        if (fromEl && fromEl.customData?.outputPort) {
          onConnectionCreate({
            id: `conn-${Date.now()}`,
            fromElementId: dragging.fromElementId,
            toElementId: targetElement.id,
            dataType: fromEl.customData.outputPort.dataType
          })
        }
      }

      setDragging(null)
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)

    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [dragging, elements, onConnectionCreate, getPortScreenPosition])

  // 过滤出启用连接的元素
  const connectableElements = elements.filter(
    el => el.customData?.connectionEnabled === true && !el.isDeleted
  )

  return (
    <svg
      ref={svgRef}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',  // 默认不拦截事件
        zIndex: 10
      }}
    >
      {/* 渲染所有连接线 */}
      {connections.map(renderConnection)}

      {/* 渲染所有连接点 */}
      {connectableElements.map(el => (
        <g key={el.id}>
          {el.customData?.inputPort && renderPort(el, 'input')}
          {el.customData?.outputPort && renderPort(el, 'output')}
        </g>
      ))}

      {/* 拖拽中的临时线 */}
      {dragging && (
        <line
          x1={dragging.startPoint[0]}
          y1={dragging.startPoint[1]}
          x2={dragging.currentPoint[0]}
          y2={dragging.currentPoint[1]}
          stroke="#666"
          strokeWidth={2}
          strokeDasharray="5,5"
        />
      )}
    </svg>
  )
}
```

**验证**: 视觉测试

---

### Phase 3: 集成到 CanvasEditor(4小时)

**修改文件**: `apps/web/src/components/canvas-editor.tsx`

**功能**:
1. 在 Excalidraw 上叠加 CanvasConnectionOverlay
2. 监听 Excalidraw 的 onChange,同步元素和视图状态
3. 管理连接数据(CRUD)

**核心集成代码**:
```typescript
import { CanvasConnectionOverlay } from './canvas-connection-overlay'
import type { ElementConnection } from '@loomic/shared'

export function CanvasEditor({ canvasId, userId }) {
  const [excalidrawAPI, setExcalidrawAPI] = useState(null)
  const [connections, setConnections] = useState<ElementConnection[]>([])
  const [elements, setElements] = useState<ExcalidrawElement[]>([])
  const [appState, setAppState] = useState(null)

  // 从 Excalidraw onChange 同步状态
  const handleExcalidrawChange = useCallback((
    changedElements: ExcalidrawElement[],
    changedAppState: AppState
  ) => {
    setElements(changedElements)
    setAppState(changedAppState)

    // 检测元素删除,清理关联连接
    const elementIds = new Set(changedElements.map(el => el.id))
    setConnections(prev =>
      prev.filter(conn =>
        elementIds.has(conn.fromElementId) &&
        elementIds.has(conn.toElementId)
      )
    )
  }, [])

  // 创建连接
  const handleConnectionCreate = useCallback((conn: ElementConnection) => {
    setConnections(prev => [...prev, conn])
    // TODO: 保存到后端
  }, [])

  // 删除连接
  const handleConnectionDelete = useCallback((connId: string) => {
    setConnections(prev => prev.filter(c => c.id !== connId))
    // TODO: 保存到后端
  }, [])

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {/* Excalidraw 画布 */}
      <Excalidraw
        ref={setExcalidrawAPI}
        onChange={handleExcalidrawChange}
        // ... 其他配置
      />

      {/* 连接层 */}
      {excalidrawAPI && appState && (
        <CanvasConnectionOverlay
          elements={elements}
          connections={connections}
          appState={appState}
          onConnectionCreate={handleConnectionCreate}
          onConnectionDelete={handleConnectionDelete}
        />
      )}
    </div>
  )
}
```

**验证**: 手动测试拖线功能

---

### Phase 4: 持久化连接数据(3小时)

**修改文件**: `apps/server/src/features/canvas/canvas-service.ts`

**功能**: 将连接数据保存到画布 content 中

```typescript
// 保存时
export async function saveCanvas(input: SaveCanvasInput) {
  const { canvasId, userId, content } = input

  // content 中应该包含 connections
  const canvasContent = {
    elements: content.elements,
    appState: content.appState,
    files: content.files,
    connections: content.connections || []  // 新增
  }

  await db.update('canvases')
    .set({ content: canvasContent })
    .where('id', canvasId)
    .and('user_id', userId)
}

// 加载时
export async function loadCanvas(canvasId: string, userId: string) {
  const canvas = await db.query(...)

  // 返回包含 connections 的完整 content
  return {
    ...canvas,
    content: {
      elements: canvas.content.elements || [],
      appState: canvas.content.appState || {},
      files: canvas.content.files || {},
      connections: canvas.content.connections || []  // 确保有默认值
    }
  }
}
```

**修改文件**: `apps/web/src/hooks/use-canvas-persistence.ts`

```typescript
// 在保存时包含 connections
const saveCanvas = useCallback(async () => {
  await serverApi.saveCanvas({
    canvasId,
    userId,
    content: {
      elements: excalidrawAPI.getSceneElements(),
      appState: excalidrawAPI.getAppState(),
      files: excalidrawAPI.getFiles(),
      connections  // 添加连接数据
    }
  })
}, [canvasId, userId, connections, excalidrawAPI])
```

**验证**: 保存后刷新页面,连接依然存在

---

### Phase 5: 自动标记可连接元素(2小时)

**目标**: 创建图片/视频元素时自动添加连接支持

**修改文件**: `apps/web/src/lib/canvas-elements.ts`

```typescript
// 创建图片元素时
export function createImageElement(options: {
  x: number
  y: number
  width: number
  height: number
  fileId: string
  // ... 其他选项
}) {
  return {
    // ... Excalidraw 元素属性
    customData: {
      ...customData,
      // 自动启用连接
      connectionEnabled: true,
      outputPort: {
        type: 'output' as const,
        dataType: 'image' as const
      }
    }
  }
}

// 创建视频元素时
export function createVideoElement(options) {
  return {
    // ... Excalidraw 元素属性
    customData: {
      ...customData,
      // 自动启用连接
      connectionEnabled: true,
      outputPort: {
        type: 'output' as const,
        dataType: 'video' as const
      }
    }
  }
}
```

**验证**: 新创建的组件自动显示连接点

---

### Phase 6: 数据流执行引擎(可选,6小时)

**目标**: 根据连接关系执行数据传递(如果需要实际执行数据流)

**新建文件**: `apps/server/src/features/canvas/canvas-dataflow-executor.ts`

```typescript
import type { ElementConnection } from '@loomic/shared'

// 拓扑排序(Kahn 算法)
function topologicalSort(
  elementIds: string[],
  connections: ElementConnection[]
): string[] | null {
  const inDegree = new Map<string, number>()
  const graph = new Map<string, string[]>()

  // 初始化
  elementIds.forEach(id => {
    inDegree.set(id, 0)
    graph.set(id, [])
  })

  // 构建图
  connections.forEach(conn => {
    graph.get(conn.fromElementId)?.push(conn.toElementId)
    inDegree.set(conn.toElementId, (inDegree.get(conn.toElementId) || 0) + 1)
  })

  // BFS
  const queue: string[] = []
  const result: string[] = []

  inDegree.forEach((degree, id) => {
    if (degree === 0) queue.push(id)
  })

  while (queue.length > 0) {
    const id = queue.shift()!
    result.push(id)

    graph.get(id)?.forEach(neighbor => {
      const newDegree = inDegree.get(neighbor)! - 1
      inDegree.set(neighbor, newDegree)
      if (newDegree === 0) {
        queue.push(neighbor)
      }
    })
  }

  // 检测循环
  return result.length === elementIds.length ? result : null
}

// 执行数据流
export async function executeCanvasDataflow(
  canvasId: string,
  userId: string
): Promise<{ success: boolean; results: Record<string, any> }> {
  // 1. 加载画布
  const canvas = await loadCanvas(canvasId, userId)
  const { elements, connections } = canvas.content

  // 2. 过滤可执行元素
  const executableElements = elements.filter(
    el => el.customData?.connectionEnabled && !el.isDeleted
  )

  // 3. 拓扑排序
  const elementIds = executableElements.map(el => el.id)
  const executionOrder = topologicalSort(elementIds, connections || [])

  if (!executionOrder) {
    throw new Error('检测到循环依赖,无法执行')
  }

  // 4. 按顺序执行
  const dataCache = new Map<string, any>()

  for (const elementId of executionOrder) {
    const element = executableElements.find(e => e.id === elementId)
    if (!element) continue

    // 收集输入数据
    const inputConnections = (connections || []).filter(
      conn => conn.toElementId === elementId
    )

    const inputs: Record<string, any> = {}
    inputConnections.forEach(conn => {
      const inputData = dataCache.get(conn.fromElementId)
      if (inputData) {
        inputs[conn.fromElementId] = inputData
      }
    })

    // 执行节点
    const output = await executeElement(element, inputs, userId)

    // 缓存输出
    if (element.customData?.outputPort) {
      dataCache.set(elementId, output)
    }
  }

  return {
    success: true,
    results: Object.fromEntries(dataCache)
  }
}

// 执行单个元素
async function executeElement(
  element: ExcalidrawElement,
  inputs: Record<string, any>,
  userId: string
): Promise<any> {
  // 图片元素: 返回图片 URL
  if (element.type === 'image') {
    return element.customData?.storageUrl || element.fileId
  }

  // 视频元素: 返回视频 URL
  if (element.type === 'embeddable' && element.customData?.isVideo) {
    return element.link
  }

  // 未来可以扩展更多处理逻辑...
  return null
}
```

**验证**: 集成测试

---

### Phase 7: 测试与优化(4小时)

**测试场景**:
1. ✅ 创建两个生图组件,拖线连接
2. ✅ 移动组件,连接线跟随
3. ✅ 缩放画布,连接点视觉大小不变
4. ✅ 旋转组件,连接点位置正确
5. ✅ 保存并重新加载,连接保持
6. ✅ 删除组件,关联连接自动清理
7. ✅ 点击连接线可以删除
8. ✅ 拖线到空白处取消连接

**性能优化**:
- 连接点渲染使用 `React.memo`
- 只在元素或视图变化时重新计算位置
- 大量连接时使用虚拟化

**优化代码示例**:
```typescript
// 优化连接点渲染
const MemoizedPort = memo(({
  element,
  portType,
  appState,
  onDragStart
}: PortProps) => {
  // ... 渲染逻辑
}, (prev, next) => {
  // 只在关键属性变化时重新渲染
  return (
    prev.element.id === next.element.id &&
    prev.element.x === next.element.x &&
    prev.element.y === next.element.y &&
    prev.element.width === next.element.width &&
    prev.element.height === next.element.height &&
    prev.element.angle === next.element.angle &&
    prev.appState.zoom.value === next.appState.zoom.value &&
    prev.appState.scrollX === next.appState.scrollX &&
    prev.appState.scrollY === next.appState.scrollY
  )
})
```

---

## 关键文件清单

### 新建文件:
1. `packages/shared/src/canvas-connections.ts` - 连接类型定义
2. `apps/web/src/components/canvas-connection-overlay.tsx` - SVG 连接层
3. `apps/server/src/features/canvas/canvas-dataflow-executor.ts` - 数据流执行引擎(可选)

### 修改文件:
1. `packages/shared/src/contracts.ts` - 导出连接类型
2. `apps/web/src/components/canvas-editor.tsx` - 集成连接层
3. `apps/web/src/lib/canvas-elements.ts` - 自动标记可连接元素
4. `apps/server/src/features/canvas/canvas-service.ts` - 持久化连接数据
5. `apps/web/src/hooks/use-canvas-persistence.ts` - 保存连接数据

---

## 工作量评估

| 阶段 | 任务 | 工时 |
|------|------|------|
| Phase 0 | 清理错误代码 | 2h |
| Phase 1 | 数据模型扩展 | 2h |
| Phase 2 | SVG 连接层组件 | 8h |
| Phase 3 | 集成到 CanvasEditor | 4h |
| Phase 4 | 持久化连接数据 | 3h |
| Phase 5 | 自动标记可连接元素 | 2h |
| Phase 6 | 数据流执行引擎(可选) | 6h |
| Phase 7 | 测试与优化 | 4h |
| **总计** | | **31h (4天)** |

---

## 技术风险与缓解

### 风险:
1. **坐标转换复杂**: Excalidraw 的坐标系 + 缩放 + 旋转
2. **事件冲突**: 连接点拖拽 vs Excalidraw 元素拖拽
3. **性能**: 大量元素时的连接点渲染和位置计算

### 缓解:
1. 逐步测试坐标转换,分离缩放、平移、旋转的处理
2. 使用 `pointerEvents` 精确控制,连接点区域独占事件
3. React.memo + 虚拟化 + 按需渲染

---

## 与错误方案的对比

| 维度 | 错误方案(React Flow) | 正确方案(SVG 叠加) |
|------|---------------------|-------------------|
| 视图切换 | 需要 | 不需要 ✅ |
| Excalidraw 特性 | 丢失 | 完全保留 ✅ |
| 用户体验 | 割裂 | 一致 ✅ |
| 工作量 | 40h | 31h ✅ |
| 学习曲线 | 需要学 React Flow | 纯手写,可控 ✅ |
| 与现有画布集成 | 独立系统 | 原生集成 ✅ |
| 数据复杂度 | 高(两套系统) | 低(一套系统) ✅ |

**结论**: SVG 叠加方案更符合需求,工作量更少,用户体验更好。

---

## 执行记录（2026-10-25）

### 目标与验收结果

本次目标：清理独立 React Flow 方案，在现有 Excalidraw 画布实现原生连接交互，完成连接校验、持久化和生成器引用传递，并通过自动化验证。

| 阶段 | 状态 | 实际交付 |
|------|------|----------|
| Phase 0 | 已完成 | 移除独立 React Flow 视图、相关工具与依赖，保留现有 Excalidraw 画布。 |
| Phase 1 | 已完成 | 共享连接类型及前后端校验；拒绝无效端点、自连接、重复连接、类型不匹配与循环依赖。 |
| Phase 2 | 已完成 | SVG 连接点与贝塞尔连线；支持平移、缩放、旋转、拖线、取消、键盘连接及确认删除。 |
| Phase 3 | 已完成 | 集成现有 CanvasEditor；连接变更进入 Excalidraw 撤销/重做历史，删除端点后过滤关联连接。 |
| Phase 4 | 已完成 | 保存、离页刷新与重新加载均保留连接；兼容从顶层连接数据恢复元素连接元数据。 |
| Phase 5 | 已完成 | 自动标记图片、视频及实际生成器占位组件；现有生成按钮读取上游图片，生成完成后保留组件 ID 和连接。 |
| Phase 6（可选） | 延后 | 未新增整图执行引擎；已通过现有图片/视频生成入口实现连接引用传递。 |
| Phase 7 | 已完成核心验证 | 自动化测试、类型检查、格式检查及真实页面只读视觉检查通过；已使用 memo 和按相关属性更新的位置计算。 |

连接的运行时来源为源元素的 `customData.connections`，以复用 Excalidraw 的历史机制；保存时同步派生顶层 `content.connections`。生成时实时解析上游图片，对尚未完成的上游生成器给出明确错误；生成结果原位替换，连接持续有效。图片生成接口同时补齐参考图传递和边界校验。

### 验证记录

- `pnpm test`：792 项通过，7 项依赖外部环境的集成测试跳过（workspace 35、shared 101、server 403、web 253）。
- `pnpm typecheck`：全部 5 个包通过。
- Biome：27 个新增或修改的 TS、TSX、JSON 文件检查通过。
- `git diff --check`：通过；应用及测试源码中无 React Flow 残留。
- 本地真实页面只读检查：现有画布及生成器连接点正常显示，位置对齐；未修改用户画布数据。

### 保留范围与限制

- 未调用付费图片/视频服务执行真实生成；生成引用传递及结果替换由自动化测试覆盖。
- 7 项环境相关集成测试未执行，外部服务端到端行为仍需在相应环境验证。
- 可选整图执行引擎及大量连接的虚拟化暂不实施；后续出现整图执行需求或实测性能瓶颈时再扩展。
- 未提交或部署；本次目标的核心验收已完成。

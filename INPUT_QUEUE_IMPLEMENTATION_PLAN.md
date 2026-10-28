# 输入队列系统实现计划

## 项目信息
- **项目**: Loomic
- **功能**: 输入队列系统 (Message Queue System)
- **目标**: 允许用户在 AI streaming 回复时继续输入并排队消息
- **预计工作量**: 4-6 天

---

## 一、功能概述

### 问题描述
当前 Loomic 在 AI 回复时完全禁用输入框，用户必须等待回复完成才能输入下一个问题。这导致：
1. 连续提问效率低下
2. 等待过程中思路容易丢失
3. 无法"一口气"提出多个相关问题

### 解决方案
实现**输入队列系统**：
- AI 回复时输入框保持可用
- 按 **Tab 键** 将消息加入队列
- AI 完成当前回复后自动发送队列中的下一条消息
- 用户可以预览、编辑、删除队列中的消息

### 核心价值
- ✅ 不打断用户思路
- ✅ 提升连续提问效率
- ✅ 防止输入内容丢失

---

## 二、设计决策（方案 A）

### 2.1 键盘交互
| 按键 | AI 回复中 | 无 AI 任务 |
|------|-----------|-----------|
| **Enter** | 加入队列 | 立即发送 |
| **Tab** | 加入队列 | 立即发送（同 Enter） |
| **Shift+Enter** | 换行 | 换行 |

**理由**：
- Enter = 用户习惯的"提交"动作
- Tab = "延迟动作"的隐喻
- 简单易记，不引入新快捷键

### 2.2 队列 UI
**轻量级指示器 + 可展开面板**：
```
┌─────────────────────────────────────┐
│ [输入框内容]                         │
└─────────────────────────────────────┘
  📋 2 messages queued  [View Queue]
```

点击 "View Queue" 展开详细面板：
```
┌─────────────────────────────────────┐
│ Queued Messages (2)            [×]  │
├─────────────────────────────────────┤
│ 1. How to implement auth?      [×]  │
│    2 attachments                    │
│                                     │
│ 2. Can you review my PR?       [×]  │
│    1 mention: @canvas-img-1         │
└─────────────────────────────────────┘
```

**优点**：
- 不占用垂直空间
- 需要时才展开
- 清晰展示队列状态

### 2.3 队列失败处理
**暂停队列 + 用户决策**：
1. AI 回复失败 → 停止自动发送
2. 显示错误提示："Message failed. Queue paused."
3. 用户选择：
   - **Retry** → 重新发送失败消息
   - **Skip** → 跳过，发送下一条
   - **Clear Queue** → 清空所有队列

### 2.4 切换会话处理
**队列与会话绑定，切换时清空**：
- 切换会话前：提示 "You have 3 queued messages. Clear or keep?"
- 用户选择清空 → 队列丢弃
- 用户选择保留 → 暂不支持（Phase 3）

**Phase 1 实现**：切换会话时自动清空队列

### 2.5 队列长度限制
**最多 10 条消息**：
- 达到上限时显示："Queue is full (10 messages)"
- 必须等待队列消化后才能继续排队

---

## 三、数据结构设计

### 3.1 QueuedMessage 类型
```typescript
interface QueuedMessage {
  id: string;                    // 唯一标识 (crypto.randomUUID())
  text: string;                  // 纯文本内容
  contentBlocks: ContentBlock[]; // 富文本块（text/mention/image）
  attachments: ImageAttachment[]; // 附件列表
  mentions: MessageMention[];     // @mention 引用
  queuedAt: Date;                // 排队时间
  status: 'pending' | 'sending' | 'sent' | 'failed'; // 状态
}
```

### 3.2 MessageQueueAPI
```typescript
interface MessageQueueAPI {
  // 状态
  queue: QueuedMessage[];
  isEmpty: boolean;
  length: number;

  // 操作
  enqueue: (draft: DraftMessage) => string;  // 返回 id
  dequeue: () => QueuedMessage | null;
  remove: (id: string) => void;
  edit: (id: string) => void;               // 加载到输入框
  clear: () => void;
  updateStatus: (id: string, status: QueuedMessage['status']) => void;
}
```

---

## 四、实现步骤

### Phase 1: 核心功能（2-3 天）

#### Step 1: 创建类型定义
**文件**: `packages/shared/src/types/message-queue.ts`
```typescript
export interface QueuedMessage {
  id: string;
  text: string;
  contentBlocks: ContentBlock[];
  attachments: ImageAttachment[];
  mentions: MessageMention[];
  queuedAt: Date;
  status: 'pending' | 'sending' | 'sent' | 'failed';
}

export interface MessageQueueState {
  queue: QueuedMessage[];
  isProcessing: boolean;
}
```

**验证**：TypeScript 编译通过

---

#### Step 2: 实现 useMessageQueue Hook
**文件**: `apps/web/src/hooks/use-message-queue.ts`

**功能**：
- `enqueue(message)` - 添加到队列尾部
- `dequeue()` - 取出队列首条
- `remove(id)` - 删除指定消息
- `clear()` - 清空队列
- `updateStatus(id, status)` - 更新消息状态

**实现要点**：
1. 使用 `useState<QueuedMessage[]>([])` 管理队列
2. `enqueue` 生成唯一 id (`crypto.randomUUID()`)
3. 检查队列长度限制（MAX_QUEUE_SIZE = 10）
4. 所有操作使用 `useCallback` 包裹避免重渲染

**验证**：
```typescript
// 单元测试
const { enqueue, dequeue, queue } = useMessageQueue();
const id = enqueue({ text: 'test', ... });
expect(queue.length).toBe(1);
expect(queue[0].id).toBe(id);
```

---

#### Step 3: 修改 ChatInput 添加 Tab 键处理
**文件**: `apps/web/src/components/chat-input.tsx`

**修改点 1**: 添加 `messageQueue` prop
```typescript
interface ChatInputProps {
  // ... 现有 props
  messageQueue: ReturnType<typeof useMessageQueue>; // 新增
}
```

**修改点 2**: 新增 `handleQueue` 函数
```typescript
const handleQueue = useCallback(() => {
  if (!canSubmit) return;

  const text = readPlainText(editorRef.current);
  const blocks = getInlineBlocks();

  // 添加到队列
  const id = messageQueue.enqueue({
    text,
    contentBlocks: blocks,
    attachments: [...attachments],
    mentions: [...mentions],
  });

  // 清空输入框
  clearInput();

  // Toast 提示
  toast.success(`Message queued (${messageQueue.length} in queue)`);
}, [canSubmit, messageQueue, attachments, mentions, clearInput]);
```

**修改点 3**: 修改 `handleKeyDown` 函数
```typescript
const handleKeyDown = (e: React.KeyboardEvent) => {
  // Tab 键排队
  if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    if (streaming) {
      handleQueue();  // AI 回复中 → 排队
    } else {
      handleSubmit(); // 无任务 → 立即发送
    }
    return;
  }

  // Enter 键提交
  if (e.key === 'Enter' && !e.shiftKey && !isComposing) {
    e.preventDefault();
    if (streaming) {
      handleQueue();  // AI 回复中 → 排队
    } else {
      handleSubmit(); // 无任务 → 立即发送
    }
    return;
  }

  // Shift+Enter 换行（保持原有逻辑）
  // ...
};
```

**验证**：
1. AI 回复时按 Tab → 输入框清空，Toast 显示 "Message queued"
2. 无任务时按 Tab → 消息立即发送
3. AI 回复时按 Enter → 同 Tab 行为

---

#### Step 4: 修改 useChatSidebarSend 添加自动发送逻辑
**文件**: `apps/web/src/hooks/use-chat-sidebar-send.ts`

**修改点 1**: 添加 `messageQueue` 参数
```typescript
export function useChatSidebarSend({
  messageQueue, // 新增
  // ... 现有参数
}: {
  messageQueue: ReturnType<typeof useMessageQueue>;
  // ...
}) {
  // ...
}
```

**修改点 2**: 新增队列消息发送函数
```typescript
const sendQueuedMessage = useCallback(async (message: QueuedMessage) => {
  try {
    messageQueue.updateStatus(message.id, 'sending');

    // 调用现有的 saveMessage API
    await saveMessage({
      sessionId: activeSessionId,
      content: message.contentBlocks,
      projectId,
      imageModelPreference,
      videoModelPreference,
    });

    messageQueue.updateStatus(message.id, 'sent');

    // 从队列中移除
    messageQueue.remove(message.id);

  } catch (error) {
    console.error('Failed to send queued message:', error);
    messageQueue.updateStatus(message.id, 'failed');
    toast.error('Failed to send queued message. Queue paused.');
  }
}, [messageQueue, activeSessionId, projectId, imageModelPreference, videoModelPreference]);
```

**修改点 3**: 监听 streaming 状态变化，自动发送队列
```typescript
useEffect(() => {
  // AI 完成回复 且 队列非空 且 没有失败的消息
  if (!streaming && !messageQueue.isEmpty) {
    const hasFailed = messageQueue.queue.some(msg => msg.status === 'failed');
    if (hasFailed) {
      // 队列暂停，等待用户处理
      return;
    }

    const next = messageQueue.dequeue();
    if (next) {
      toast.info(`Sending queued message (${messageQueue.length} remaining)`);
      sendQueuedMessage(next);
    }
  }
}, [streaming, messageQueue, sendQueuedMessage]);
```

**验证**：
1. 排队 2 条消息
2. AI 完成第 1 条回复 → 自动发送第 2 条
3. AI 完成第 2 条回复 → 自动发送第 3 条（如有）
4. 队列清空后无动作

---

#### Step 5: 集成到 ChatSidebarPanel
**文件**: `apps/web/src/components/chat-sidebar-panel.tsx`

**修改点 1**: 在组件顶层初始化 `useMessageQueue`
```typescript
export function ChatSidebarPanel({ ... }: ChatSidebarPanelProps) {
  const messageQueue = useMessageQueue();

  // ... 现有逻辑
}
```

**修改点 2**: 传递给 ChatInput
```typescript
<ChatInput
  // ... 现有 props
  messageQueue={messageQueue}
/>
```

**修改点 3**: 传递给 useChatSidebarSend
```typescript
const sendLogic = useChatSidebarSend({
  messageQueue, // 新增
  // ... 现有参数
});
```

**验证**：编译通过，功能正常

---

### Phase 2: UI 增强（1-2 天）

#### Step 6: 实现 MessageQueueIndicator 组件
**文件**: `apps/web/src/components/message-queue-indicator.tsx`

**功能**：显示队列计数 + "View Queue" 按钮

**实现**：
```typescript
import { FileText } from 'lucide-react';

interface MessageQueueIndicatorProps {
  queueLength: number;
  onViewQueue: () => void;
}

export function MessageQueueIndicator({
  queueLength,
  onViewQueue
}: MessageQueueIndicatorProps) {
  if (queueLength === 0) return null;

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 text-sm text-zinc-400">
      <FileText className="w-4 h-4" />
      <span>
        {queueLength} message{queueLength > 1 ? 's' : ''} queued
      </span>
      <button
        onClick={onViewQueue}
        className="text-blue-400 hover:text-blue-300 underline"
      >
        View Queue
      </button>
    </div>
  );
}
```

**验证**：
- 队列为空 → 不显示
- 队列有 1 条 → 显示 "1 message queued"
- 队列有 3 条 → 显示 "3 messages queued"
- 点击 "View Queue" → 触发回调

---

#### Step 7: 实现 MessageQueuePanel 组件
**文件**: `apps/web/src/components/message-queue-panel.tsx`

**功能**：队列预览面板，支持编辑、删除

**子组件**：`QueueItem`

**实现要点**：
1. 使用 `framer-motion` 实现展开/折叠动画
2. 每个队列项显示：
   - 索引（1, 2, 3...）
   - 消息预览（前 50 字符）
   - 附件数量
   - Mention 数量
   - 编辑按钮（加载到输入框）
   - 删除按钮
3. hover 时显示操作按钮（`group-hover`）
4. 最大高度 `max-h-64` + 滚动

**完整代码**：
```typescript
import { motion, AnimatePresence } from 'framer-motion';
import { X, Edit2 } from 'lucide-react';
import { QueuedMessage } from '@/types/message-queue';

interface MessageQueuePanelProps {
  queue: QueuedMessage[];
  onRemove: (id: string) => void;
  onEdit: (id: string) => void;
  onClose: () => void;
}

export function MessageQueuePanel({
  queue,
  onRemove,
  onEdit,
  onClose
}: MessageQueuePanelProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      className="absolute bottom-full left-0 right-0 mb-2 bg-zinc-900 border border-zinc-800 rounded-lg shadow-lg max-h-64 overflow-y-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-zinc-800 sticky top-0 bg-zinc-900">
        <h3 className="text-sm font-medium text-zinc-300">
          Queued Messages ({queue.length})
        </h3>
        <button
          onClick={onClose}
          className="text-zinc-400 hover:text-zinc-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Queue Items */}
      <div className="divide-y divide-zinc-800">
        {queue.map((message, index) => (
          <QueueItem
            key={message.id}
            index={index}
            message={message}
            onRemove={() => onRemove(message.id)}
            onEdit={() => onEdit(message.id)}
          />
        ))}
      </div>
    </motion.div>
  );
}

interface QueueItemProps {
  index: number;
  message: QueuedMessage;
  onRemove: () => void;
  onEdit: () => void;
}

function QueueItem({ index, message, onRemove, onEdit }: QueueItemProps) {
  const preview = message.text.slice(0, 50) + (message.text.length > 50 ? '...' : '');
  const hasAttachments = message.attachments.length > 0;
  const hasMentions = message.mentions.length > 0;

  return (
    <div className="flex items-start gap-3 px-4 py-3 hover:bg-zinc-800/50 group">
      {/* Index */}
      <div className="flex-shrink-0 w-6 h-6 flex items-center justify-center rounded-full bg-zinc-800 text-xs text-zinc-400">
        {index + 1}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <p className="text-sm text-zinc-300 truncate">{preview}</p>

        {/* Metadata */}
        {(hasAttachments || hasMentions) && (
          <div className="flex items-center gap-3 mt-1 text-xs text-zinc-500">
            {hasAttachments && (
              <span>
                {message.attachments.length} attachment{message.attachments.length > 1 ? 's' : ''}
              </span>
            )}
            {hasMentions && (
              <span>
                {message.mentions.length} mention{message.mentions.length > 1 ? 's' : ''}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <button
          onClick={onEdit}
          className="p-1 text-zinc-400 hover:text-zinc-300"
          title="Edit"
        >
          <Edit2 className="w-4 h-4" />
        </button>
        <button
          onClick={onRemove}
          className="p-1 text-zinc-400 hover:text-red-400"
          title="Remove"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
```

**验证**：
- 显示正确的队列计数
- 每个队列项显示预览、附件数、mention 数
- hover 显示编辑/删除按钮
- 点击编辑 → 触发 onEdit 回调
- 点击删除 → 触发 onRemove 回调

---

#### Step 8: 集成队列 UI 到 ChatSidebarPanel
**文件**: `apps/web/src/components/chat-sidebar-panel.tsx`

**修改点 1**: 添加队列面板显示状态
```typescript
const [showQueuePanel, setShowQueuePanel] = useState(false);
```

**修改点 2**: 实现编辑队列消息逻辑
```typescript
const handleEditQueueMessage = useCallback((id: string) => {
  const message = messageQueue.queue.find(msg => msg.id === id);
  if (!message) return;

  // 从队列中移除
  messageQueue.remove(id);

  // 恢复到输入框
  // TODO: 调用 ChatInput 的 restoreDraft 方法
  // 需要在 ChatInput 中暴露 restoreDraft 接口

  // 关闭队列面板
  setShowQueuePanel(false);

  toast.info('Message loaded to input');
}, [messageQueue]);
```

**修改点 3**: 在输入框下方添加队列 UI
```typescript
<div className="relative">
  {/* 队列面板（弹出） */}
  <AnimatePresence>
    {showQueuePanel && (
      <MessageQueuePanel
        queue={messageQueue.queue}
        onRemove={(id) => {
          messageQueue.remove(id);
          toast.success('Message removed from queue');
        }}
        onEdit={handleEditQueueMessage}
        onClose={() => setShowQueuePanel(false)}
      />
    )}
  </AnimatePresence>

  {/* 队列指示器 */}
  <MessageQueueIndicator
    queueLength={messageQueue.length}
    onViewQueue={() => setShowQueuePanel(true)}
  />

  {/* 输入框 */}
  <ChatInput
    // ... props
    messageQueue={messageQueue}
  />
</div>
```

**验证**：
1. 排队消息 → 显示 "N messages queued"
2. 点击 "View Queue" → 弹出队列面板
3. 点击编辑 → 消息加载到输入框
4. 点击删除 → 消息从队列移除
5. 点击 × 关闭面板 → 面板消失

---

#### Step 9: ChatInput 暴露 restoreDraft 方法
**文件**: `apps/web/src/components/chat-input.tsx`

**修改点 1**: 使用 `useImperativeHandle` 暴露方法
```typescript
export interface ChatInputRef {
  restoreDraft: (draft: {
    text: string;
    contentBlocks: ContentBlock[];
    attachments: ImageAttachment[];
    mentions: MessageMention[];
  }) => void;
}

export const ChatInput = forwardRef<ChatInputRef, ChatInputProps>(
  function ChatInput({ ... }, ref) {
    // ... 现有代码

    useImperativeHandle(ref, () => ({
      restoreDraft: (draft) => {
        // 恢复纯文本
        if (editorRef.current) {
          editorRef.current.textContent = draft.text;
        }

        // 恢复附件
        setAttachments(draft.attachments);

        // 恢复 mentions（需要重建 DOM 节点）
        // TODO: 实现复杂的 mention 恢复逻辑

        // 聚焦输入框
        editorRef.current?.focus();
      },
    }), []);

    // ...
  }
);
```

**修改点 2**: ChatSidebarPanel 使用 ref
```typescript
const chatInputRef = useRef<ChatInputRef>(null);

const handleEditQueueMessage = useCallback((id: string) => {
  const message = messageQueue.queue.find(msg => msg.id === id);
  if (!message) return;

  messageQueue.remove(id);

  // 使用 ref 恢复草稿
  chatInputRef.current?.restoreDraft({
    text: message.text,
    contentBlocks: message.contentBlocks,
    attachments: message.attachments,
    mentions: message.mentions,
  });

  setShowQueuePanel(false);
  toast.info('Message loaded to input');
}, [messageQueue]);

// ...

<ChatInput
  ref={chatInputRef}
  // ... props
/>
```

**验证**：
1. 排队一条带附件的消息
2. 点击编辑 → 输入框恢复文本和附件
3. 输入框自动聚焦

---

### Phase 3: 优化（1 天）

#### Step 10: 添加快捷键提示
**文件**: `apps/web/src/components/chat-input.tsx`

**实现**：在输入框下方显示提示文字
```typescript
<div className="text-xs text-zinc-500 px-3 py-1">
  Press <kbd className="px-1 py-0.5 bg-zinc-800 rounded">Enter</kbd> to send
  {streaming && (
    <>
      {' | '}Press <kbd className="px-1 py-0.5 bg-zinc-800 rounded">Tab</kbd> to queue
    </>
  )}
</div>
```

**验证**：
- 无任务时：显示 "Press Enter to send"
- AI 回复时：显示 "Press Enter to send | Press Tab to queue"

---

#### Step 11: 添加队列失败重试机制
**文件**: `apps/web/src/hooks/use-chat-sidebar-send.ts`

**修改**: 发送失败时不自动移除，等待用户决策
```typescript
const sendQueuedMessage = useCallback(async (message: QueuedMessage) => {
  try {
    messageQueue.updateStatus(message.id, 'sending');
    await saveMessage(/* ... */);
    messageQueue.updateStatus(message.id, 'sent');
    messageQueue.remove(message.id); // 成功后移除
  } catch (error) {
    console.error('Failed to send queued message:', error);
    messageQueue.updateStatus(message.id, 'failed');

    // 显示重试/跳过/清空选项（使用 toast 或自定义 UI）
    toast.error(
      'Failed to send queued message. Queue paused.',
      {
        actions: [
          { label: 'Retry', onClick: () => sendQueuedMessage(message) },
          { label: 'Skip', onClick: () => {
            messageQueue.remove(message.id);
            // 继续发送下一条
            const next = messageQueue.dequeue();
            if (next) sendQueuedMessage(next);
          }},
          { label: 'Clear Queue', onClick: () => messageQueue.clear() },
        ],
      }
    );
  }
}, [/* ... */]);
```

**验证**：
1. 模拟网络错误（关闭后端）
2. 队列消息发送失败 → 显示错误 toast
3. 点击 "Retry" → 重新发送
4. 点击 "Skip" → 跳过，发送下一条
5. 点击 "Clear Queue" → 清空队列

---

#### Step 12: 切换会话时清空队列
**文件**: `apps/web/src/components/chat-sidebar-panel.tsx`

**修改**: 监听 `activeSessionId` 变化
```typescript
useEffect(() => {
  if (!messageQueue.isEmpty) {
    // 切换会话前提示用户
    const confirmed = window.confirm(
      `You have ${messageQueue.length} queued message${messageQueue.length > 1 ? 's' : ''}. Clear queue?`
    );
    if (confirmed) {
      messageQueue.clear();
    }
  }
}, [activeSessionId]);
```

**验证**：
1. 排队 2 条消息
2. 切换到另一个会话 → 弹出确认对话框
3. 点击 "确定" → 队列清空
4. 点击 "取消" → 队列保留（可选，Phase 3 优化）

---

## 五、测试清单

### 5.1 功能测试
- [ ] AI 回复中按 Tab → 消息加入队列
- [ ] AI 回复中按 Enter → 消息加入队列
- [ ] 无任务时按 Tab/Enter → 立即发送
- [ ] AI 完成回复 → 自动发送队列首条
- [ ] 队列指示器显示正确计数
- [ ] 点击 "View Queue" → 展开队列面板
- [ ] 队列面板显示正确的消息预览
- [ ] 点击编辑 → 消息加载到输入框
- [ ] 点击删除 → 消息从队列移除
- [ ] 达到队列上限（10 条）→ 显示提示

### 5.2 边界测试
- [ ] 排队时附件正在上传 → 等待上传完成
- [ ] 排队消息包含 @ mention → 正确序列化和恢复
- [ ] 排队消息包含图片附件 → 正确显示
- [ ] AI 回复失败 → 队列暂停，显示重试选项
- [ ] 切换会话 → 提示清空队列
- [ ] 快速连续排队 → 无重复消息

### 5.3 UI 测试
- [ ] 队列面板动画流畅
- [ ] hover 显示操作按钮
- [ ] 队列项正确显示附件数和 mention 数
- [ ] Toast 提示文案正确
- [ ] 快捷键提示正确显示

---

## 六、关键文件清单

### 新增文件
```
packages/shared/src/types/message-queue.ts              # 类型定义
apps/web/src/hooks/use-message-queue.ts                 # 队列 Hook
apps/web/src/components/message-queue-indicator.tsx     # 队列指示器
apps/web/src/components/message-queue-panel.tsx         # 队列面板
```

### 修改文件
```
apps/web/src/components/chat-input.tsx                  # Tab 键处理 + restoreDraft
apps/web/src/hooks/use-chat-sidebar-send.ts             # 自动发送队列
apps/web/src/components/chat-sidebar-panel.tsx          # 集成队列 UI
```

---

## 七、注意事项

### 7.1 代码质量
- ✅ 所有新增函数使用 `useCallback` 包裹
- ✅ 组件使用 `React.memo` 优化（如需要）
- ✅ TypeScript 类型完整，无 `any`
- ✅ 添加必要的日志（`console.log('Queue enqueued:', id)`）
- ✅ 添加 TODO 注释标记未完成功能

### 7.2 用户体验
- ✅ Toast 提示清晰简洁
- ✅ 动画流畅（framer-motion）
- ✅ 错误处理友好（失败时给出明确选项）
- ✅ 快捷键提示可见

### 7.3 遵循 Loomic 规范
- ✅ 遵循 CLAUDE.md 中的代码组织原则
- ✅ 使用 Conventional Commits 提交格式
- ✅ 单一职责：每个组件只做一件事
- ✅ 文件拆分：组件不超过 400 行

---

## 八、提交规范

### 提交消息格式
```
feat(web): add message queue system

Phase 1: Core functionality
- Create useMessageQueue hook
- Add Tab key handler in ChatInput
- Auto-send queued messages when AI completes
- Add MessageQueueIndicator component

Phase 2: UI enhancement
- Add MessageQueuePanel with edit/delete
- Integrate queue UI into ChatSidebarPanel
- Add keyboard shortcuts hint

Phase 3: Optimization
- Add retry mechanism for failed messages
- Clear queue on session switch
- Add queue length limit (10 messages)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

### Pull Request 标题
```
feat(web): add message queue system for continuous input
```

### PR 描述模板
```markdown
## 修改内容
实现输入队列系统，允许用户在 AI 回复时继续输入并排队消息

## 核心功能
- ✅ Tab/Enter 键排队消息
- ✅ AI 完成回复后自动发送队列
- ✅ 队列预览面板（编辑/删除）
- ✅ 失败重试机制
- ✅ 队列长度限制（10 条）

## 测试
- [x] 本地运行通过
- [x] TypeScript 编译通过
- [x] 手动测试所有功能
- [x] 边界情况测试通过

## 截图
[粘贴队列 UI 截图]

## 相关 Issue
Closes #XXX
```

---

## 九、验收标准

### 最小可用产品（MVP）
- [x] 用户可以在 AI 回复时按 Tab 排队消息
- [x] 队列中的消息会自动依次发送
- [x] 用户可以查看队列中的消息
- [x] 用户可以删除队列中的消息
- [x] 队列失败时有明确提示

### 完整功能
- [x] 队列指示器显示计数
- [x] 队列面板支持编辑和删除
- [x] 快捷键提示清晰可见
- [x] 失败消息可以重试或跳过
- [x] 切换会话时清空队列
- [x] 队列长度限制生效

---

## 十、后续优化（Phase 4，可选）

1. **队列拖拽排序**：调整队列消息顺序
2. **队列跨会话持久化**：切换会话后恢复队列
3. **队列批量操作**：全选、批量删除
4. **队列优先级**：标记某条消息为高优先级
5. **队列定时发送**：延迟发送队列消息
6. **队列 localStorage 持久化**：刷新页面后恢复队列

---

**预计完成时间**: 4-6 天
**责任人**: Codex
**联系方式**: 在 Loomic 项目根目录执行此计划

---

**Skipped**: 未设计队列的数据库持久化、未考虑多设备同步
**Risk**: 队列与 WebSocket 重连逻辑需仔细测试，避免消息重复发送

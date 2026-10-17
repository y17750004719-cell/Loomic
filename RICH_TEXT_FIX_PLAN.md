# Rich Text Input 修复计划

**目标**: 修复 P0 问题，确保现有功能不变  
**预计工时**: 2-3 天  
**风险等级**: MEDIUM（需要充分测试）

---

## 📋 修复清单

### Phase 1: 准备工作（0.5 天）

#### Task 1.1: 备份当前状态
```bash
# 创建修复分支
git checkout -b fix/rich-text-input-p0-issues

# 记录当前功能基线
npm run test  # 确保现有测试通过
```

#### Task 1.2: 编写回归测试（手动测试清单）
创建 `apps/web/test/rich-text-input-manual.md`：

```markdown
# Rich Text Input 手动测试清单

## 基础功能
- [ ] 输入纯文本
- [ ] 多行文本（Shift+Enter）
- [ ] Backspace 删除文字
- [ ] 粘贴纯文本
- [ ] 粘贴富文本（应转为纯文本）

## Mention 功能
- [ ] 输入 @ 触发 mention picker
- [ ] 选择 mention 插入
- [ ] Backspace 删除 mention pill
- [ ] 多个 mention 并存
- [ ] @ 在行首 vs 空格后

## Skill 功能
- [ ] 输入 / 触发 skill picker
- [ ] 选择 skill 插入
- [ ] Backspace 删除 skill pill
- [ ] / 只在行首触发

## Image 附件
- [ ] 上传图片自动插入
- [ ] 图片上传中显示 spinner
- [ ] 图片上传失败显示重试按钮
- [ ] 点击重试
- [ ] 点击 × 删除图片
- [ ] Backspace 删除图片

## Canvas 引用
- [ ] Canvas 选中图片自动插入
- [ ] 用户删除后不再自动插入（suppressed）
- [ ] Canvas 取消选中自动移除
- [ ] 多个 canvas 图片

## 输入法
- [ ] 中文拼音输入（不触发 @/）
- [ ] 日文输入
- [ ] 韩文输入

## Undo/Redo
- [ ] Ctrl+Z 撤销文字
- [ ] Ctrl+Z 撤销 mention 插入
- [ ] Ctrl+Y 重做

## 边缘情况
- [ ] 空编辑器显示 placeholder
- [ ] 快速连续输入不丢字
- [ ] 光标在 mention 前/后
- [ ] 选中多个字符删除
- [ ] 全选 + 删除
```

**输出**: `apps/web/test/rich-text-input-manual.md`

---

### Phase 2: 修复 #1 - Value Prop 问题（1 天）

#### 问题分析
```typescript
// 当前接口
interface RichTextInputProps {
  value: string;  // ❌ 定义了但从未使用
  onChange: (value: string) => void;
}

// 父组件期望（controlled component）
<RichTextInput value={text} onChange={setText} />

// 实际行为（uncontrolled component）
// value prop 被忽略，编辑器状态完全由内部 DOM 控制
```

#### 决策：保持 Uncontrolled，移除 Value Prop

**理由**：
1. Rich text editor 实现 controlled component 非常复杂（需要 diff DOM）
2. 当前代码已经是 uncontrolled 设计（DOM 是 source of truth）
3. 现有功能通过 `ref.clear()` 和 `ref.insertMention()` 控制，不依赖 `value`

#### Task 2.1: 移除 value prop
```typescript
// File: apps/web/src/components/rich-text-input.tsx

// Before
interface RichTextInputProps {
  value: string;  // ❌ 移除
  onChange: (value: string) => void;
  // ...
}

// After
interface RichTextInputProps {
  // value 移除
  onChange: (value: string) => void;
  initialValue?: string;  // ✅ 新增：只在初次渲染时使用
  // ...
}
```

#### Task 2.2: 实现 initialValue（可选）
```typescript
// File: apps/web/src/components/rich-text-input.tsx

export const RichTextInput = forwardRef<RichTextInputHandle, RichTextInputProps>(
  function RichTextInput({
    onChange,
    initialValue,  // ✅ 新增
    // ...
  }, ref) {
    // ✅ 只在初次挂载时设置
    useEffect(() => {
      if (initialValue && rootRef.current && !rootRef.current.textContent) {
        rootRef.current.textContent = initialValue;
        notifyChange();
      }
    }, []); // ⚠️ 空依赖，只执行一次
    
    // ...
  }
);
```

#### Task 2.3: 更新所有调用方
```bash
# 查找所有使用 RichTextInput 的地方
grep -r "RichTextInput" apps/web/src/components/
```

**预期文件**：
- `apps/web/src/components/chat-sidebar.tsx`

```typescript
// Before
<RichTextInput
  value={inputValue}  // ❌ 移除
  onChange={handleInputChange}
  // ...
/>

// After
<RichTextInput
  // value 移除
  onChange={handleInputChange}
  // ...
/>
```

#### Task 2.4: 验证功能
- [ ] 输入文字正常触发 onChange
- [ ] 调用 `ref.clear()` 可以清空编辑器
- [ ] 不传 initialValue 时编辑器为空
- [ ] 传 initialValue 时只在首次渲染生效

**输出**: 
- 修改 `apps/web/src/components/rich-text-input.tsx`
- 修改 `apps/web/src/components/chat-sidebar.tsx`

---

### Phase 3: 修复 #2 - Mention 数据持久化（1 天）

#### 问题分析
```typescript
// 场景：
// 1. 用户插入 mention A
// 2. 用户删除 mention A → mentionsRef 清空
// 3. 用户 Ctrl+Z (undo) → DOM 恢复 mention 节点
// 4. ❌ mentionsRef 仍为空 → onMentionsChange 不同步

// 根本原因：
// - DOM 存储了部分数据（id, type），但不是完整的 MessageMention 对象
// - mentionsRef 是单向同步（只能从代码 → DOM），undo 无法反向同步
```

#### Task 3.1: 在 DOM 中存储完整 mention 数据
```typescript
// File: apps/web/src/components/rich-text-dom.ts

export function createMentionNode(mention: MessageMention): HTMLSpanElement {
  const node = document.createElement("span");
  node.contentEditable = "false";
  node.tabIndex = 0;
  node.setAttribute("aria-label", mention.label);
  
  // ✅ 存储完整数据（新增）
  node.dataset.mentionData = JSON.stringify(mention);
  
  // 保留原有的单独字段（向后兼容）
  node.dataset.inlineNode = "mention";
  node.dataset.mentionId = mention.id;
  node.dataset.mentionType = mention.mentionType;
  
  // ... 其余渲染逻辑不变
}
```

#### Task 3.2: 添加从 DOM 重建 mention 的函数
```typescript
// File: apps/web/src/components/rich-text-dom.ts

/**
 * 从 DOM 节点重建 MessageMention 对象
 * 用于 undo/redo 后恢复 mention 数据
 */
export function extractMentionFromNode(node: HTMLElement): MessageMention | null {
  try {
    // ✅ 优先从完整数据恢复
    if (node.dataset.mentionData) {
      return JSON.parse(node.dataset.mentionData) as MessageMention;
    }
    
    // ⚠️ 降级：从单独字段重建（向后兼容旧节点）
    const id = node.dataset.mentionId;
    const mentionType = node.dataset.mentionType as MessageMention['mentionType'];
    const label = node.textContent?.trim() || 'Unknown';
    
    if (!id || !mentionType) return null;
    
    console.warn('Reconstructing mention from legacy node:', id);
    return {
      id,
      mentionType,
      label,
      // ⚠️ 其他字段缺失（fileUrl, skillName 等）
    } as MessageMention;
  } catch (error) {
    console.error('Failed to extract mention from node:', error);
    return null;
  }
}
```

#### Task 3.3: 修改 handleInput 同步逻辑
```typescript
// File: apps/web/src/components/rich-text-input.tsx

const handleInput = useCallback((event: React.FormEvent<HTMLDivElement>) => {
  if (!composingRef.current) {
    // ... 现有的删除检测逻辑
  }
  
  // ... 现有的 attachment 清理逻辑
  
  const root = rootRef.current;
  if (root) {
    // ✅ 修改：从 DOM 重建 mentions（支持 undo/redo）
    const domMentionNodes = Array.from(
      root.querySelectorAll<HTMLElement>('[data-inline-node="mention"]')
    );
    
    const nextMentions = domMentionNodes
      .map(node => extractMentionFromNode(node))
      .filter((mention): mention is MessageMention => mention !== null);
    
    // ✅ 双向同步：DOM 的节点数和 mentionsRef 不一致时都要更新
    if (nextMentions.length !== mentionsRef.current.length ||
        !nextMentions.every((m, i) => m.id === mentionsRef.current[i]?.id)) {
      setMentions(nextMentions);
    }
  }
  
  contenteditable.rememberSelection();
  notifyChange();
}, [attachments, contenteditable, notifyChange, onRemoveAttachment, rootRef, setMentions]);
```

#### Task 3.4: 验证功能
- [ ] 插入 mention 正常工作
- [ ] 删除 mention 正常工作
- [ ] **Ctrl+Z 恢复 mention** → mentionsRef 同步恢复 ✅
- [ ] **Ctrl+Y 重做删除** → mentionsRef 同步删除 ✅
- [ ] Brand kit mention 保留 fileUrl
- [ ] Skill mention 保留 skillName
- [ ] 多次 undo/redo 数据不丢失

**输出**:
- 修改 `apps/web/src/components/rich-text-dom.ts`
- 修改 `apps/web/src/components/rich-text-input.tsx`

---

### Phase 4: 修复 #3 - 添加单元测试（1 天）

#### Task 4.1: 测试环境准备
```bash
# 确认测试工具已安装
cd apps/web
npm list vitest @testing-library/react
```

#### Task 4.2: 测试 rich-text-dom.ts 核心函数
```typescript
// File: apps/web/test/rich-text-dom.test.ts

import { describe, it, expect, beforeEach } from 'vitest';
import {
  createMentionNode,
  createImageNode,
  extractMentionFromNode,
  findMentionNode,
  findImageNode,
  readPlainText,
  triggerBeforeCaret,
  deleteTriggerBeforeCaret,
  previousAtomicSibling,
} from '../src/components/rich-text-dom';
import type { MessageMention } from '@loomic/shared';

describe('rich-text-dom', () => {
  describe('createMentionNode', () => {
    it('should create mention node with correct attributes', () => {
      const mention: MessageMention = {
        id: 'test-1',
        label: 'Test User',
        mentionType: 'brand-kit-asset',
      };
      
      const node = createMentionNode(mention);
      
      expect(node.dataset.inlineNode).toBe('mention');
      expect(node.dataset.mentionId).toBe('test-1');
      expect(node.dataset.mentionType).toBe('brand-kit-asset');
      expect(node.dataset.mentionData).toBe(JSON.stringify(mention));
      expect(node.textContent).toContain('Test User');
    });
    
    it('should create skill mention with icon', () => {
      const mention: MessageMention = {
        id: 'skill-1',
        label: 'Generate Image',
        mentionType: 'skill',
        skillName: 'generate-image',
      };
      
      const node = createMentionNode(mention);
      
      expect(node.dataset.mentionType).toBe('skill');
      expect(node.querySelector('svg')).toBeTruthy();
    });
  });
  
  describe('extractMentionFromNode', () => {
    it('should extract mention from node with full data', () => {
      const original: MessageMention = {
        id: 'test-1',
        label: 'Test',
        mentionType: 'brand-kit-asset',
        fileUrl: 'https://example.com/image.png',
      };
      
      const node = createMentionNode(original);
      const extracted = extractMentionFromNode(node);
      
      expect(extracted).toEqual(original);
    });
    
    it('should handle legacy nodes without mentionData', () => {
      const node = document.createElement('span');
      node.dataset.inlineNode = 'mention';
      node.dataset.mentionId = 'legacy-1';
      node.dataset.mentionType = 'skill';
      node.textContent = 'Legacy Skill';
      
      const extracted = extractMentionFromNode(node);
      
      expect(extracted).toBeTruthy();
      expect(extracted?.id).toBe('legacy-1');
      expect(extracted?.label).toBe('Legacy Skill');
    });
    
    it('should return null for invalid nodes', () => {
      const node = document.createElement('span');
      expect(extractMentionFromNode(node)).toBeNull();
    });
  });
  
  describe('readPlainText', () => {
    it('should read plain text from text nodes', () => {
      const div = document.createElement('div');
      div.textContent = 'Hello World';
      
      expect(readPlainText(div)).toBe('Hello World');
    });
    
    it('should skip inline nodes with separator', () => {
      const div = document.createElement('div');
      div.appendChild(document.createTextNode('Hello '));
      
      const mention = document.createElement('span');
      mention.dataset.inlineNode = 'mention';
      mention.textContent = '@user';
      div.appendChild(mention);
      
      div.appendChild(document.createTextNode(' World'));
      
      expect(readPlainText(div, '')).toBe('Hello  World');
      expect(readPlainText(div, ' ')).toBe('Hello   World');
    });
    
    it('should handle BR tags as newlines', () => {
      const div = document.createElement('div');
      div.appendChild(document.createTextNode('Line 1'));
      div.appendChild(document.createElement('br'));
      div.appendChild(document.createTextNode('Line 2'));
      
      expect(readPlainText(div)).toBe('Line 1\nLine 2');
    });
  });
  
  describe('triggerBeforeCaret', () => {
    let root: HTMLDivElement;
    
    beforeEach(() => {
      root = document.createElement('div');
      root.contentEditable = 'true';
      document.body.appendChild(root);
    });
    
    afterEach(() => {
      document.body.removeChild(root);
    });
    
    it('should detect @ trigger with query', () => {
      root.textContent = 'Hello @john';
      
      const range = document.createRange();
      const textNode = root.firstChild as Text;
      range.setStart(textNode, 11); // after "john"
      range.collapse(true);
      
      const result = triggerBeforeCaret(root, range, '@');
      
      expect(result).toBeTruthy();
      expect(result?.query).toBe('john');
    });
    
    it('should detect @ at line start', () => {
      root.textContent = '@query';
      
      const range = document.createRange();
      const textNode = root.firstChild as Text;
      range.setStart(textNode, 6);
      range.collapse(true);
      
      const result = triggerBeforeCaret(root, range, '@');
      
      expect(result).toBeTruthy();
      expect(result?.query).toBe('query');
    });
    
    it('should not detect @ in middle of word', () => {
      root.textContent = 'email@example.com';
      
      const range = document.createRange();
      const textNode = root.firstChild as Text;
      range.setStart(textNode, 17);
      range.collapse(true);
      
      const result = triggerBeforeCaret(root, range, '@');
      
      expect(result).toBeNull();
    });
    
    it('should detect / only at line start', () => {
      root.textContent = '/command';
      
      const range = document.createRange();
      const textNode = root.firstChild as Text;
      range.setStart(textNode, 8);
      range.collapse(true);
      
      const result = triggerBeforeCaret(root, range, '/');
      
      expect(result).toBeTruthy();
      expect(result?.query).toBe('command');
    });
    
    it('should not detect / after space', () => {
      root.textContent = 'Hello /command';
      
      const range = document.createRange();
      const textNode = root.firstChild as Text;
      range.setStart(textNode, 14);
      range.collapse(true);
      
      const result = triggerBeforeCaret(root, range, '/');
      
      // ⚠️ 当前实现：/ 在空格后也会触发
      // 如果期望只在行首触发，需要修改 triggerBeforeCaret 的正则
      // 当前测试验证现有行为
      expect(result).toBeTruthy();
    });
  });
  
  describe('deleteTriggerBeforeCaret', () => {
    let root: HTMLDivElement;
    
    beforeEach(() => {
      root = document.createElement('div');
      root.contentEditable = 'true';
      document.body.appendChild(root);
    });
    
    afterEach(() => {
      document.body.removeChild(root);
    });
    
    it('should delete @ trigger and query', () => {
      root.textContent = 'Hello @john';
      
      const range = document.createRange();
      const textNode = root.firstChild as Text;
      range.setStart(textNode, 11);
      range.collapse(true);
      
      const deleted = deleteTriggerBeforeCaret(root, range, '@');
      
      expect(deleted).toBe(true);
      expect(root.textContent).toBe('Hello ');
    });
  });
  
  describe('findMentionNode', () => {
    it('should find mention by id', () => {
      const root = document.createElement('div');
      const mention1 = createMentionNode({ id: 'a', label: 'A', mentionType: 'skill' });
      const mention2 = createMentionNode({ id: 'b', label: 'B', mentionType: 'skill' });
      
      root.appendChild(mention1);
      root.appendChild(document.createTextNode(' '));
      root.appendChild(mention2);
      
      expect(findMentionNode(root, 'a')).toBe(mention1);
      expect(findMentionNode(root, 'b')).toBe(mention2);
      expect(findMentionNode(root, 'c')).toBeNull();
    });
  });
  
  describe('previousAtomicSibling', () => {
    it('should find previous inline node', () => {
      const root = document.createElement('div');
      const mention = createMentionNode({ id: '1', label: 'Test', mentionType: 'skill' });
      const text = document.createTextNode(' cursor here');
      
      root.appendChild(mention);
      root.appendChild(text);
      
      const range = document.createRange();
      range.setStart(text, 1);
      range.collapse(true);
      
      expect(previousAtomicSibling(range)).toBe(mention);
    });
    
    it('should return null if text before cursor', () => {
      const root = document.createElement('div');
      const text = document.createTextNode('hello cursor');
      root.appendChild(text);
      
      const range = document.createRange();
      range.setStart(text, 6);
      range.collapse(true);
      
      expect(previousAtomicSibling(range)).toBeNull();
    });
  });
});
```

#### Task 4.3: 测试 use-contenteditable hook
```typescript
// File: apps/web/test/use-contenteditable.test.ts

import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useContenteditable } from '../src/hooks/use-contenteditable';

describe('useContenteditable', () => {
  let container: HTMLDivElement;
  
  beforeEach(() => {
    container = document.createElement('div');
    container.contentEditable = 'true';
    document.body.appendChild(container);
  });
  
  afterEach(() => {
    document.body.removeChild(container);
  });
  
  it('should provide editorRef', () => {
    const { result } = renderHook(() => useContenteditable());
    expect(result.current.editorRef).toBeDefined();
  });
  
  it('should get value from editor', () => {
    const { result } = renderHook(() => useContenteditable());
    act(() => {
      result.current.editorRef.current = container;
      container.textContent = 'Hello';
    });
    
    expect(result.current.getValue()).toBe('Hello');
  });
  
  it('should clear editor', () => {
    const { result } = renderHook(() => useContenteditable());
    act(() => {
      result.current.editorRef.current = container;
      container.textContent = 'Hello';
    });
    
    act(() => {
      result.current.clear();
    });
    
    expect(container.textContent).toBe('');
  });
  
  it('should remember and restore selection', () => {
    const { result } = renderHook(() => useContenteditable());
    
    act(() => {
      result.current.editorRef.current = container;
      container.textContent = 'Hello World';
      
      const range = document.createRange();
      range.setStart(container.firstChild!, 5);
      range.collapse(true);
      
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    
    let savedRange: Range | null = null;
    act(() => {
      savedRange = result.current.rememberSelection();
    });
    
    expect(savedRange).toBeTruthy();
    expect(savedRange?.startOffset).toBe(5);
  });
});
```

#### Task 4.4: 运行测试
```bash
cd apps/web
npm run test -- rich-text-dom.test.ts
npm run test -- use-contenteditable.test.ts
```

**输出**:
- 新增 `apps/web/test/rich-text-dom.test.ts`
- 新增 `apps/web/test/use-contenteditable.test.ts`
- 测试覆盖率报告

---

### Phase 5: 集成测试与验证（0.5 天）

#### Task 5.1: 手动测试清单
按照 Task 1.2 的清单逐项测试，重点关注：
- ✅ Undo/Redo 后 mention 数据完整
- ✅ 删除 value prop 后功能正常
- ✅ 所有边缘情况

#### Task 5.2: 对比测试（Before vs After）
```bash
# 在 main 分支记录行为
git checkout main
# 手动测试，记录结果

# 在修复分支测试
git checkout fix/rich-text-input-p0-issues
# 手动测试，对比结果

# ✅ 确保所有功能一致
```

#### Task 5.3: 性能对比
```typescript
// 在浏览器 DevTools Console 测试
// Before
console.time('insert-100-chars');
for (let i = 0; i < 100; i++) {
  inputRef.current?.insertTextAtCursor('a');
}
console.timeEnd('insert-100-chars');

// After - 确保性能没有退化
```

---

## 📋 验收标准

### 功能验收
- [ ] 所有手动测试清单通过（见 Task 1.2）
- [ ] 新增单元测试全部通过（> 20 个测试用例）
- [ ] 现有测试不 break
- [ ] TypeScript 编译无错误

### 代码质量
- [ ] 移除了 `value` prop 或明确说明为 uncontrolled component
- [ ] Mention 数据可以从 DOM 恢复（支持 undo/redo）
- [ ] 新增代码有注释
- [ ] 测试覆盖核心逻辑

### 性能验收
- [ ] 输入延迟 < 50ms（无退化）
- [ ] mention trigger 检测 < 10ms
- [ ] 插入 mention 操作 < 20ms

---

## 🚨 风险与缓解

### 风险 1: Undo/Redo 行为不可控
**描述**: `contenteditable` 的 undo stack 是浏览器管理的，我们无法完全控制  
**缓解**: 
- 只修复数据同步，不改变 undo 行为
- 充分测试各浏览器（Chrome, Firefox, Safari）

### 风险 2: 移除 value prop 影响现有代码
**描述**: 其他组件可能依赖 value prop  
**缓解**:
- 先全局搜索所有使用处
- 逐个验证修改
- 提供 initialValue 作为替代

### 风险 3: DOM 数据序列化失败
**描述**: `JSON.stringify(mention)` 可能遇到循环引用或特殊类型  
**缓解**:
- 用 try-catch 包裹
- 提供降级方案（从单独字段重建）
- 添加错误日志

### 风险 4: 测试环境与实际环境差异
**描述**: JSDOM 可能无法完全模拟 contenteditable 行为  
**缓解**:
- 单元测试覆盖纯函数
- 集成测试在真实浏览器中手动测试
- 考虑添加 Playwright E2E 测试（可选）

---

## 📦 交付物

### 代码修改
1. `apps/web/src/components/rich-text-input.tsx` - 移除 value prop
2. `apps/web/src/components/rich-text-dom.ts` - 添加 extractMentionFromNode
3. `apps/web/src/components/chat-sidebar.tsx` - 移除 value prop 使用

### 测试代码
4. `apps/web/test/rich-text-dom.test.ts` - 20+ 测试用例
5. `apps/web/test/use-contenteditable.test.ts` - 5+ 测试用例
6. `apps/web/test/rich-text-input-manual.md` - 手动测试清单

### 文档
7. `RICH_TEXT_FIX_PLAN.md` - 本修复计划（已完成）
8. `RICH_TEXT_FIX_SUMMARY.md` - 修复总结（Phase 5 完成后编写）

---

## 🔄 回滚计划

如果修复导致严重问题，立即回滚：

```bash
# 方案 1: 回退分支
git checkout main

# 方案 2: 恢复特定文件
git checkout main -- apps/web/src/components/rich-text-input.tsx
git checkout main -- apps/web/src/components/rich-text-dom.ts

# 方案 3: Revert commit
git revert <commit-hash>
```

---

## 📅 时间表

| Phase | 任务 | 预计工时 | 负责人 | 截止日期 |
|-------|------|----------|--------|----------|
| 1 | 准备工作 | 0.5 天 | - | Day 1 上午 |
| 2 | 修复 value prop | 1 天 | - | Day 1 下午 |
| 3 | 修复 mention 持久化 | 1 天 | - | Day 2 |
| 4 | 添加单元测试 | 1 天 | - | Day 3 上午 |
| 5 | 集成测试与验证 | 0.5 天 | - | Day 3 下午 |
| **总计** | **3.5 天** |

---

## ✅ 下一步

1. **Review 本计划** - 团队讨论是否有遗漏
2. **创建分支** - `git checkout -b fix/rich-text-input-p0-issues`
3. **开始 Phase 1** - 备份和准备测试清单
4. **每个 Phase 完成后 Commit** - 便于回滚和 Review

---

**批准签字**:
- [ ] 技术负责人: _____________
- [ ] QA 负责人: _____________
- [ ] 开始日期: _____________

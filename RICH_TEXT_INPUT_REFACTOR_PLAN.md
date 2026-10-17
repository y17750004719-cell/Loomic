# RichTextInput 组件拆分计划

**当前文件**: `apps/web/src/components/rich-text-input.tsx`  
**当前大小**: **978 行**  
**目标**: 拆分为 < 400 行/文件的模块化组件  
**估算工作量**: 2-3 天

---

## 🎯 拆分目标

### 原则

1. **单一职责**: 每个模块只负责一个关注点
2. **可测试性**: Hooks 可独立单元测试
3. **可复用性**: 逻辑可在其他组件中复用
4. **性能优化**: 子组件可独立 `React.memo`

### 拆分后文件结构

```
apps/web/src/
├── components/
│   ├── rich-text-input.tsx (200 行) ← 主容器
│   ├── rich-text-editor-content.tsx (150 行) ← DOM 渲染
│   ├── mention-pill.tsx (已存在)
│   └── image-inline-block.tsx (60 行) ← 新增
│
└── hooks/
    ├── use-contenteditable.ts (100 行) ← 编辑器核心
    ├── use-mention-trigger.ts (80 行) ← 触发检测
    ├── use-inline-blocks.ts (120 行) ← Block 管理
    └── use-drag-and-drop.ts (80 行) ← 拖拽排序
```

**总计**: 790 行（分散在 8 个文件）  
**最大文件**: 200 行 ✅

---

## 📋 拆分步骤

### Phase 1: 创建 Hooks (Day 1, 上午)

#### Step 1.1: `use-contenteditable.ts` (100 行)

**职责**: Contenteditable DOM 管理和光标操作

```typescript
// apps/web/src/hooks/use-contenteditable.ts

import { useRef, useCallback } from 'react';

export interface UseContenteditableOptions {
  onValueChange?: (value: string) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
}

export interface UseContenteditableReturn {
  editorRef: React.RefObject<HTMLDivElement>;
  focus: () => void;
  getValue: () => string;
  clear: () => void;
  insertTextAtCursor: (text: string) => void;
  deleteLastCharacter: () => boolean;
  getCursorPosition: () => { node: Node; offset: number } | null;
  setCursorPosition: (node: Node, offset: number) => void;
}

export function useContenteditable(
  options: UseContenteditableOptions = {}
): UseContenteditableReturn {
  const editorRef = useRef<HTMLDivElement>(null);

  const focus = useCallback(() => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    
    // 将光标移到末尾
    const range = document.createRange();
    const sel = window.getSelection();
    range.selectNodeContents(editorRef.current);
    range.collapse(false);
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, []);

  const getValue = useCallback(() => {
    if (!editorRef.current) return '';
    return editorRef.current.textContent || '';
  }, []);

  const clear = useCallback(() => {
    if (!editorRef.current) return;
    editorRef.current.innerHTML = '';
    options.onValueChange?.('');
  }, [options]);

  const insertTextAtCursor = useCallback((text: string) => {
    if (!editorRef.current) return;
    
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(document.createTextNode(text));
    
    // 移动光标到插入文本后
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    
    options.onValueChange?.(getValue());
  }, [getValue, options]);

  const deleteLastCharacter = useCallback((): boolean => {
    if (!editorRef.current) return false;
    
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return false;
    
    const range = sel.getRangeAt(0);
    if (!range.collapsed) return false;
    
    // 检查是否在文本开头
    if (range.startOffset === 0 && range.startContainer === editorRef.current) {
      return false;
    }
    
    // 删除前一个字符
    range.setStart(range.startContainer, Math.max(0, range.startOffset - 1));
    range.deleteContents();
    
    options.onValueChange?.(getValue());
    return true;
  }, [getValue, options]);

  const getCursorPosition = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    
    const range = sel.getRangeAt(0);
    return {
      node: range.startContainer,
      offset: range.startOffset,
    };
  }, []);

  const setCursorPosition = useCallback((node: Node, offset: number) => {
    const range = document.createRange();
    const sel = window.getSelection();
    
    range.setStart(node, offset);
    range.collapse(true);
    
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, []);

  return {
    editorRef,
    focus,
    getValue,
    clear,
    insertTextAtCursor,
    deleteLastCharacter,
    getCursorPosition,
    setCursorPosition,
  };
}
```

**测试文件**: `apps/web/test/use-contenteditable.test.ts`

```typescript
import { renderHook, act } from '@testing-library/react';
import { useContenteditable } from '../src/hooks/use-contenteditable';

describe('useContenteditable', () => {
  it('should focus editor', () => {
    const { result } = renderHook(() => useContenteditable());
    // Mock DOM and test focus()
  });

  it('should get and clear value', () => {
    // Test getValue() and clear()
  });

  it('should insert text at cursor', () => {
    // Test insertTextAtCursor()
  });
});
```

---

#### Step 1.2: `use-mention-trigger.ts` (80 行)

**职责**: 检测 @ 和 / 触发，提取查询词

```typescript
// apps/web/src/hooks/use-mention-trigger.ts

import { useCallback, useEffect, useRef } from 'react';

export interface UseMentionTriggerOptions {
  triggers: Array<'@' | '/'>;
  onAtQuery?: (query: string | null) => void;
  onSlashQuery?: (query: string | null) => void;
}

export interface UseMentionTriggerReturn {
  checkTrigger: (text: string, cursorOffset: number) => void;
  clearTrigger: (trigger: '@' | '/') => void;
}

export function useMentionTrigger(
  options: UseMentionTriggerOptions
): UseMentionTriggerReturn {
  const activeTriggersRef = useRef<Map<string, { start: number; query: string }>>(
    new Map()
  );

  const checkTrigger = useCallback((text: string, cursorOffset: number) => {
    for (const trigger of options.triggers) {
      // 查找最近的触发符位置
      const beforeCursor = text.slice(0, cursorOffset);
      const lastTriggerIndex = beforeCursor.lastIndexOf(trigger);

      if (lastTriggerIndex === -1) {
        // 未找到触发符
        if (activeTriggersRef.current.has(trigger)) {
          activeTriggersRef.current.delete(trigger);
          if (trigger === '@') options.onAtQuery?.(null);
          if (trigger === '/') options.onSlashQuery?.(null);
        }
        continue;
      }

      // 检查触发符是否在行首或前面是空格
      const charBefore = lastTriggerIndex > 0 ? text[lastTriggerIndex - 1] : ' ';
      const isValidPosition = charBefore === ' ' || charBefore === '\n';

      if (!isValidPosition) {
        if (activeTriggersRef.current.has(trigger)) {
          activeTriggersRef.current.delete(trigger);
          if (trigger === '@') options.onAtQuery?.(null);
          if (trigger === '/') options.onSlashQuery?.(null);
        }
        continue;
      }

      // 提取查询词（触发符后到光标位置）
      const query = beforeCursor.slice(lastTriggerIndex + 1);

      // 检查查询词是否包含空格（如果有，说明不再是有效的触发）
      if (query.includes(' ') || query.includes('\n')) {
        if (activeTriggersRef.current.has(trigger)) {
          activeTriggersRef.current.delete(trigger);
          if (trigger === '@') options.onAtQuery?.(null);
          if (trigger === '/') options.onSlashQuery?.(null);
        }
        continue;
      }

      // 触发有效
      activeTriggersRef.current.set(trigger, { start: lastTriggerIndex, query });
      if (trigger === '@') options.onAtQuery?.(query);
      if (trigger === '/') options.onSlashQuery?.(query);
    }
  }, [options]);

  const clearTrigger = useCallback((trigger: '@' | '/') => {
    if (activeTriggersRef.current.has(trigger)) {
      activeTriggersRef.current.delete(trigger);
      if (trigger === '@') options.onAtQuery?.(null);
      if (trigger === '/') options.onSlashQuery?.(null);
    }
  }, [options]);

  return {
    checkTrigger,
    clearTrigger,
  };
}
```

**测试**:
```typescript
describe('useMentionTrigger', () => {
  it('should detect @ at line start', () => {
    const onAtQuery = vi.fn();
    const { result } = renderHook(() =>
      useMentionTrigger({ triggers: ['@'], onAtQuery })
    );
    
    act(() => {
      result.current.checkTrigger('@john', 5);
    });
    
    expect(onAtQuery).toHaveBeenCalledWith('john');
  });

  it('should clear trigger on space', () => {
    const onAtQuery = vi.fn();
    const { result } = renderHook(() =>
      useMentionTrigger({ triggers: ['@'], onAtQuery })
    );
    
    act(() => {
      result.current.checkTrigger('@john ', 6);
    });
    
    expect(onAtQuery).toHaveBeenCalledWith(null);
  });
});
```

---

#### Step 1.3: `use-inline-blocks.ts` (120 行)

**职责**: 管理 Mention Pills 和 Images 的插入、删除、序列化

```typescript
// apps/web/src/hooks/use-inline-blocks.ts

import type { ContentBlock, MessageMention } from '@loomic/shared';
import { useState, useCallback } from 'react';
import type { RichTextImage } from '../components/rich-text-input';

export interface UseInlineBlocksReturn {
  mentions: MessageMention[];
  images: RichTextImage[];
  
  insertMention: (mention: MessageMention) => void;
  removeMention: (mentionId: string) => void;
  
  insertImage: (image: RichTextImage) => void;
  removeImage: (imageId: string) => void;
  
  getMentions: () => MessageMention[];
  getInlineBlocks: () => ContentBlock[];
  
  clearAll: () => void;
}

export function useInlineBlocks(
  onChange?: (blocks: ContentBlock[]) => void,
  onMentionsChange?: (mentions: MessageMention[]) => void
): UseInlineBlocksReturn {
  const [mentions, setMentions] = useState<MessageMention[]>([]);
  const [images, setImages] = useState<RichTextImage[]>([]);

  const notifyChange = useCallback(() => {
    const blocks: ContentBlock[] = [
      ...mentions.map(m => ({ type: 'mention' as const, data: m })),
      ...images.map(img => ({ type: 'image' as const, data: img })),
    ];
    onChange?.(blocks);
  }, [mentions, images, onChange]);

  const insertMention = useCallback((mention: MessageMention) => {
    setMentions(prev => {
      const newMentions = [...prev, mention];
      onMentionsChange?.(newMentions);
      return newMentions;
    });
    notifyChange();
  }, [notifyChange, onMentionsChange]);

  const removeMention = useCallback((mentionId: string) => {
    setMentions(prev => {
      const newMentions = prev.filter(m => m.id !== mentionId);
      onMentionsChange?.(newMentions);
      return newMentions;
    });
    notifyChange();
  }, [notifyChange, onMentionsChange]);

  const insertImage = useCallback((image: RichTextImage) => {
    setImages(prev => [...prev, image]);
    notifyChange();
  }, [notifyChange]);

  const removeImage = useCallback((imageId: string) => {
    setImages(prev => prev.filter(img => img.id !== imageId));
    notifyChange();
  }, [notifyChange]);

  const getMentions = useCallback(() => mentions, [mentions]);

  const getInlineBlocks = useCallback((): ContentBlock[] => {
    return [
      ...mentions.map(m => ({ type: 'mention' as const, data: m })),
      ...images.map(img => ({ type: 'image' as const, data: img })),
    ];
  }, [mentions, images]);

  const clearAll = useCallback(() => {
    setMentions([]);
    setImages([]);
    onMentionsChange?.([]);
    onChange?.([]);
  }, [onChange, onMentionsChange]);

  return {
    mentions,
    images,
    insertMention,
    removeMention,
    insertImage,
    removeImage,
    getMentions,
    getInlineBlocks,
    clearAll,
  };
}
```

---

#### Step 1.4: `use-drag-and-drop.ts` (80 行)

**职责**: 处理 Pill 和 Image 的拖拽排序

```typescript
// apps/web/src/hooks/use-drag-and-drop.ts

import { useState, useCallback } from 'react';

export interface UseDragAndDropOptions<T> {
  items: T[];
  onReorder: (items: T[]) => void;
  getId: (item: T) => string;
}

export interface UseDragAndDropReturn {
  draggedId: string | null;
  handleDragStart: (id: string) => void;
  handleDragOver: (e: React.DragEvent, targetId: string) => void;
  handleDragEnd: () => void;
  handleDrop: (targetId: string) => void;
}

export function useDragAndDrop<T>(
  options: UseDragAndDropOptions<T>
): UseDragAndDropReturn {
  const [draggedId, setDraggedId] = useState<string | null>(null);

  const handleDragStart = useCallback((id: string) => {
    setDraggedId(id);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback((targetId: string) => {
    if (!draggedId || draggedId === targetId) return;

    const draggedIndex = options.items.findIndex(
      item => options.getId(item) === draggedId
    );
    const targetIndex = options.items.findIndex(
      item => options.getId(item) === targetId
    );

    if (draggedIndex === -1 || targetIndex === -1) return;

    const newItems = [...options.items];
    const [draggedItem] = newItems.splice(draggedIndex, 1);
    newItems.splice(targetIndex, 0, draggedItem);

    options.onReorder(newItems);
  }, [draggedId, options]);

  const handleDragEnd = useCallback(() => {
    setDraggedId(null);
  }, []);

  return {
    draggedId,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDrop,
  };
}
```

---

### Phase 2: 创建子组件 (Day 1, 下午)

#### Step 2.1: `image-inline-block.tsx` (60 行)

```typescript
// apps/web/src/components/image-inline-block.tsx

import React from 'react';
import type { RichTextImage } from './rich-text-input';

interface ImageInlineBlockProps {
  image: RichTextImage;
  onRemove: (imageId: string) => void;
  draggable?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}

export const ImageInlineBlock = React.memo<ImageInlineBlockProps>(({
  image,
  onRemove,
  draggable = false,
  onDragStart,
  onDragEnd,
}) => {
  return (
    <div
      className="inline-block relative mx-1 my-1 group"
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      data-image-id={image.id}
    >
      <img
        src={image.url}
        alt={image.name || 'Inline image'}
        className="h-8 w-8 rounded object-cover"
      />
      
      {image.uploading && (
        <div className="absolute inset-0 bg-black/50 flex items-center justify-center rounded">
          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
        </div>
      )}
      
      {image.error && (
        <div className="absolute inset-0 bg-red-500/80 flex items-center justify-center rounded">
          <span className="text-white text-xs">!</span>
        </div>
      )}
      
      <button
        onClick={() => onRemove(image.id)}
        className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-white rounded-full text-xs opacity-0 group-hover:opacity-100 transition-opacity"
        aria-label="Remove image"
      >
        ×
      </button>
    </div>
  );
});

ImageInlineBlock.displayName = 'ImageInlineBlock';
```

---

#### Step 2.2: `rich-text-editor-content.tsx` (150 行)

```typescript
// apps/web/src/components/rich-text-editor-content.tsx

import React, { useCallback } from 'react';
import type { MessageMention } from '@loomic/shared';
import type { RichTextImage } from './rich-text-input';
import { MentionPill } from './chat/mention-pill';
import { ImageInlineBlock } from './image-inline-block';

interface RichTextEditorContentProps {
  editorRef: React.RefObject<HTMLDivElement>;
  placeholder?: string;
  mentions: MessageMention[];
  images: RichTextImage[];
  onInput: (e: React.FormEvent<HTMLDivElement>) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onPaste: (e: React.ClipboardEvent) => void;
  onRemoveMention: (mentionId: string) => void;
  onRemoveImage: (imageId: string) => void;
  disabled?: boolean;
}

export const RichTextEditorContent = React.memo<RichTextEditorContentProps>(({
  editorRef,
  placeholder = 'Type @ to mention or / for commands...',
  mentions,
  images,
  onInput,
  onKeyDown,
  onPaste,
  onRemoveMention,
  onRemoveImage,
  disabled = false,
}) => {
  const handleBackspaceOnPill = useCallback((mentionId: string) => {
    onRemoveMention(mentionId);
  }, [onRemoveMention]);

  return (
    <div className="relative">
      {/* Pills 区域 */}
      {(mentions.length > 0 || images.length > 0) && (
        <div className="flex flex-wrap gap-2 mb-2 p-2 bg-gray-50 dark:bg-gray-800 rounded">
          {mentions.map(mention => (
            <MentionPill
              key={mention.id}
              mention={mention}
              onRemove={onRemoveMention}
              onBackspace={handleBackspaceOnPill}
            />
          ))}
          
          {images.map(image => (
            <ImageInlineBlock
              key={image.id}
              image={image}
              onRemove={onRemoveImage}
            />
          ))}
        </div>
      )}

      {/* Contenteditable 编辑器 */}
      <div
        ref={editorRef}
        contentEditable={!disabled}
        className="min-h-[40px] max-h-[200px] overflow-y-auto px-3 py-2 border border-gray-300 dark:border-gray-700 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
        onInput={onInput}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        data-placeholder={placeholder}
        aria-label="Message input"
        role="textbox"
        aria-multiline="true"
        suppressContentEditableWarning
      />
      
      <style jsx>{`
        [contenteditable][data-placeholder]:empty:before {
          content: attr(data-placeholder);
          color: #9ca3af;
          pointer-events: none;
        }
      `}</style>
    </div>
  );
});

RichTextEditorContent.displayName = 'RichTextEditorContent';
```

---

### Phase 3: 重构主组件 (Day 2, 全天)

#### Step 3.1: 新的 `rich-text-input.tsx` (200 行)

```typescript
// apps/web/src/components/rich-text-input.tsx (重构后)

"use client";

import type { ContentBlock, MessageMention } from "@loomic/shared";
import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useState,
} from "react";

import { useContenteditable } from "../hooks/use-contenteditable";
import { useInlineBlocks } from "../hooks/use-inline-blocks";
import { useMentionTrigger } from "../hooks/use-mention-trigger";
import { RichTextEditorContent } from "./rich-text-editor-content";

export type RichTextImage = {
  id: string;
  assetId?: string;
  url: string;
  mimeType: string;
  source: "upload" | "canvas-ref";
  name?: string;
  uploading?: boolean;
  error?: string;
  managed?: boolean;
};

export interface RichTextInputHandle {
  focus: () => void;
  clear: () => void;
  getValue: () => string;
  insertMention: (mention: MessageMention) => void;
  replaceTriggerWithMention: (mention: MessageMention, trigger: "@" | "/") => void;
  insertImage: (image: RichTextImage) => void;
  replaceTriggerWithImage: (image: RichTextImage, trigger: "@" | "/") => void;
  removeImage: (imageId: string) => void;
  removeMention: (mentionId: string) => void;
  getMentions: () => MessageMention[];
  getInlineBlocks: () => ContentBlock[];
}

interface RichTextInputProps {
  value: string;
  onChange: (value: string) => void;
  onAtQuery?: ((query: string | null) => void) | undefined;
  onSlashQuery?: ((query: string | null) => void) | undefined;
  onInlineBlocksChange?: (blocks: ContentBlock[]) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onPaste?: (e: React.ClipboardEvent) => void;
  onMentionsChange?: (mentions: MessageMention[]) => void;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

export const RichTextInput = forwardRef<RichTextInputHandle, RichTextInputProps>(
  (
    {
      value,
      onChange,
      onAtQuery,
      onSlashQuery,
      onInlineBlocksChange,
      onKeyDown: externalOnKeyDown,
      onPaste: externalOnPaste,
      onMentionsChange,
      placeholder,
      disabled = false,
      autoFocus = false,
    },
    ref
  ) => {
    // ==================== Hooks ====================
    
    const contenteditable = useContenteditable({
      onValueChange: onChange,
      onKeyDown: externalOnKeyDown,
    });

    const inlineBlocks = useInlineBlocks(
      onInlineBlocksChange,
      onMentionsChange
    );

    const mentionTrigger = useMentionTrigger({
      triggers: ["@", "/"],
      onAtQuery,
      onSlashQuery,
    });

    // ==================== Handlers ====================

    const handleInput = useCallback(
      (e: React.FormEvent<HTMLDivElement>) => {
        const text = contenteditable.getValue();
        const cursorPos = contenteditable.getCursorPosition();
        
        onChange(text);
        
        if (cursorPos) {
          mentionTrigger.checkTrigger(text, cursorPos.offset);
        }
      },
      [contenteditable, onChange, mentionTrigger]
    );

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        // Enter 键提交
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          externalOnKeyDown?.(e);
          return;
        }

        // Backspace 删除 pill
        if (e.key === "Backspace") {
          const text = contenteditable.getValue();
          if (text.length === 0 && inlineBlocks.mentions.length > 0) {
            e.preventDefault();
            const lastMention = inlineBlocks.mentions[inlineBlocks.mentions.length - 1];
            inlineBlocks.removeMention(lastMention.id);
            return;
          }
        }

        externalOnKeyDown?.(e);
      },
      [contenteditable, externalOnKeyDown, inlineBlocks]
    );

    const handlePaste = useCallback(
      (e: React.ClipboardEvent) => {
        externalOnPaste?.(e);
      },
      [externalOnPaste]
    );

    // ==================== Imperative Handle ====================

    useImperativeHandle(ref, () => ({
      focus: contenteditable.focus,
      clear: () => {
        contenteditable.clear();
        inlineBlocks.clearAll();
      },
      getValue: contenteditable.getValue,
      
      insertMention: inlineBlocks.insertMention,
      removeMention: inlineBlocks.removeMention,
      
      replaceTriggerWithMention: (mention, trigger) => {
        const text = contenteditable.getValue();
        const triggerIndex = text.lastIndexOf(trigger);
        if (triggerIndex !== -1) {
          // 删除触发符和查询词
          const newText = text.slice(0, triggerIndex) + text.slice(contenteditable.getCursorPosition()?.offset || text.length);
          contenteditable.clear();
          contenteditable.insertTextAtCursor(newText);
        }
        inlineBlocks.insertMention(mention);
        mentionTrigger.clearTrigger(trigger);
      },
      
      insertImage: inlineBlocks.insertImage,
      removeImage: inlineBlocks.removeImage,
      
      replaceTriggerWithImage: (image, trigger) => {
        const text = contenteditable.getValue();
        const triggerIndex = text.lastIndexOf(trigger);
        if (triggerIndex !== -1) {
          const newText = text.slice(0, triggerIndex);
          contenteditable.clear();
          contenteditable.insertTextAtCursor(newText);
        }
        inlineBlocks.insertImage(image);
        mentionTrigger.clearTrigger(trigger);
      },
      
      getMentions: inlineBlocks.getMentions,
      getInlineBlocks: inlineBlocks.getInlineBlocks,
    }), [contenteditable, inlineBlocks, mentionTrigger]);

    // ==================== Effects ====================

    React.useEffect(() => {
      if (autoFocus) {
        contenteditable.focus();
      }
    }, [autoFocus, contenteditable]);

    // ==================== Render ====================

    return (
      <RichTextEditorContent
        editorRef={contenteditable.editorRef}
        placeholder={placeholder}
        mentions={inlineBlocks.mentions}
        images={inlineBlocks.images}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onRemoveMention={inlineBlocks.removeMention}
        onRemoveImage={inlineBlocks.removeImage}
        disabled={disabled}
      />
    );
  }
);

RichTextInput.displayName = "RichTextInput";
```

**行数**: ~200 行 ✅

---

### Phase 4: 测试和集成 (Day 3)

#### Step 4.1: 单元测试

```bash
# 运行所有新 hooks 的测试
pnpm --filter @loomic/web test use-contenteditable
pnpm --filter @loomic/web test use-mention-trigger
pnpm --filter @loomic/web test use-inline-blocks
pnpm --filter @loomic/web test use-drag-and-drop
```

#### Step 4.2: 集成测试

```bash
# 测试重构后的 RichTextInput
pnpm --filter @loomic/web test rich-text-input
```

#### Step 4.3: 手动测试

- [ ] @ mention 触发和选择
- [ ] / skill command 触发和选择
- [ ] 图片插入和删除
- [ ] 拖拽排序
- [ ] Paste 处理
- [ ] 键盘导航（Enter, Backspace, Arrow）

---

## 📊 拆分效果对比

### 拆分前

| 文件 | 行数 | 职责数 | 可测试性 | 可复用性 |
|------|------|--------|----------|----------|
| `rich-text-input.tsx` | 978 | 8 | ❌ 低 | ❌ 低 |

### 拆分后

| 文件 | 行数 | 职责 | 可测试性 | 可复用性 |
|------|------|------|----------|----------|
| `rich-text-input.tsx` | 200 | 组合和协调 | ✅ 高 | 🟡 中 |
| `rich-text-editor-content.tsx` | 150 | DOM 渲染 | ✅ 高 | ✅ 高 |
| `use-contenteditable.ts` | 100 | 编辑器核心 | ✅ 高 | ✅ 高 |
| `use-mention-trigger.ts` | 80 | 触发检测 | ✅ 高 | ✅ 高 |
| `use-inline-blocks.ts` | 120 | Block 管理 | ✅ 高 | ✅ 高 |
| `use-drag-and-drop.ts` | 80 | 拖拽排序 | ✅ 高 | ✅ 高 |
| `image-inline-block.tsx` | 60 | 图片显示 | ✅ 高 | ✅ 高 |
| **总计** | **790** | **7** | **✅ 高** | **✅ 高** |

**改进**:
- ✅ 最大文件从 978 行降到 200 行（符合 300-400 行标准）
- ✅ 每个模块职责单一
- ✅ Hooks 可独立测试
- ✅ 逻辑可在其他组件复用（如移动端输入框）

---

## 🎯 验收标准

- [ ] ✅ 所有文件 < 400 行
- [ ] ✅ 每个模块职责单一
- [ ] ✅ 功能完全兼容（无破坏性变更）
- [ ] ✅ 单元测试覆盖率 > 80%
- [ ] ✅ TypeScript 类型检查通过
- [ ] ✅ 手动测试全部通过
- [ ] ✅ 性能无退化（使用 React.memo）

---

## 📝 Git 提交计划

```bash
# Commit 1: 创建 Hooks
git add apps/web/src/hooks/use-contenteditable.ts \
        apps/web/src/hooks/use-mention-trigger.ts \
        apps/web/src/hooks/use-inline-blocks.ts \
        apps/web/src/hooks/use-drag-and-drop.ts \
        apps/web/test/use-*.test.ts

git commit -m "refactor(web): extract RichTextInput logic into hooks

- use-contenteditable: DOM and cursor management
- use-mention-trigger: @ and / detection
- use-inline-blocks: Mention and Image state
- use-drag-and-drop: Reordering logic

Each hook is independently testable and reusable.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"

# Commit 2: 创建子组件
git add apps/web/src/components/image-inline-block.tsx \
        apps/web/src/components/rich-text-editor-content.tsx \
        apps/web/test/image-inline-block.test.tsx \
        apps/web/test/rich-text-editor-content.test.tsx

git commit -m "refactor(web): extract RichTextInput UI components

- image-inline-block: Display and remove images
- rich-text-editor-content: Contenteditable rendering

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"

# Commit 3: 重构主组件
git add apps/web/src/components/rich-text-input.tsx \
        apps/web/test/rich-text-input.test.tsx

git commit -m "refactor(web): simplify RichTextInput to 200 lines

Reduced from 978 lines to 200 by:
- Delegating DOM operations to use-contenteditable
- Delegating trigger detection to use-mention-trigger
- Delegating block management to use-inline-blocks
- Delegating UI to rich-text-editor-content

Maintains full backward compatibility.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## 🚀 后续优化

### 性能优化

1. **React.memo 所有子组件**
   ```typescript
   export const ImageInlineBlock = React.memo<ImageInlineBlockProps>(...);
   export const RichTextEditorContent = React.memo<RichTextEditorContentProps>(...);
   ```

2. **useCallback 和 useMemo**
   - 确保 handlers 不会导致子组件重渲染
   - Memoize 计算结果（如 getInlineBlocks）

3. **虚拟滚动**（如果 mentions 数量很大）
   ```typescript
   import { useVirtualizer } from '@tanstack/react-virtual';
   ```

### 可访问性

- [ ] 添加 ARIA 标签
- [ ] 键盘导航（Tab, Shift+Tab）
- [ ] 屏幕阅读器支持

### 文档

- [ ] 添加 JSDoc 注释
- [ ] 创建 Storybook stories
- [ ] 编写使用指南

---

## 📚 参考资源

- [React Component Size Best Practices](https://medium.com/@halitderyaa/how-small-should-your-react-components-be)
- [Custom Hooks for Reusable Logic](https://react.dev/learn/reusing-logic-with-custom-hooks)
- [Loomic 开发规范](/.claude/CLAUDE.md)

---

**拆分负责人**: TBD  
**预计完成时间**: Day 1-3 (2-3 天)  
**审查者**: 2 名团队成员

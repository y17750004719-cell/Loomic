// rich-text-input.tsx - Main container (refactored from 978 lines to 200 lines)

"use client";

import type { ContentBlock, MessageMention } from "@loomic/shared";
import React, {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useEffect,
} from "react";

import { useContenteditable } from "../hooks/use-contenteditable";
import { useInlineBlocks } from "../hooks/use-inline-blocks";
import type { RichTextImage } from "../hooks/use-inline-blocks";
import { useMentionTrigger } from "../hooks/use-mention-trigger";
import { RichTextEditorContent } from "./rich-text-editor-content";

export type { RichTextImage } from "../hooks/use-inline-blocks";

export interface RichTextInputHandle {
  focus: () => void;
  clear: () => void;
  getValue: () => string;
  insertMention: (mention: MessageMention) => void;
  replaceTriggerWithMention: (
    mention: MessageMention,
    trigger: "@" | "/"
  ) => void;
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
  className?: string;
}

export const RichTextInput = forwardRef<
  RichTextInputHandle,
  RichTextInputProps
>(function RichTextInput(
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
    className = "",
  },
  ref
) {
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
      // Enter key submits
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        externalOnKeyDown?.(e);
        return;
      }

      // Backspace deletes pill when text is empty
      if (e.key === "Backspace") {
        const text = contenteditable.getValue();
        if (text.length === 0 && inlineBlocks.mentions.length > 0) {
          e.preventDefault();
          const lastMention =
            inlineBlocks.mentions[inlineBlocks.mentions.length - 1];
          if (lastMention) {
            inlineBlocks.removeMention(lastMention.id);
          }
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

  useImperativeHandle(
    ref,
    () => ({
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
          // Delete trigger and query
          const cursorPos = contenteditable.getCursorPosition();
          const newText =
            text.slice(0, triggerIndex) +
            text.slice(cursorPos?.offset || text.length);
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
    }),
    [contenteditable, inlineBlocks, mentionTrigger]
  );

  // ==================== Effects ====================

  useEffect(() => {
    if (autoFocus) {
      contenteditable.focus();
    }
  }, [autoFocus, contenteditable]);

  // ==================== Render ====================

  return (
    <div className={className}>
      <RichTextEditorContent
        editorRef={contenteditable.editorRef}
        placeholder={placeholder ?? undefined}
        mentions={inlineBlocks.mentions}
        images={inlineBlocks.images}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onRemoveMention={inlineBlocks.removeMention}
        onRemoveImage={inlineBlocks.removeImage}
        disabled={disabled}
      />
    </div>
  );
});

RichTextInput.displayName = "RichTextInput";

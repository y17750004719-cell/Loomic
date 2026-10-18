"use client";

import type { ContentBlock, MessageMention } from "@loomic/shared";
import type React from "react";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useContenteditable } from "../hooks/use-contenteditable";
import type { ImageAttachmentState } from "../hooks/use-image-attachments";
import { serializeInlineBlocks } from "../hooks/use-inline-blocks";
import { useMentionTrigger } from "../hooks/use-mention-trigger";
import { useRichTextInputEvents } from "../hooks/use-rich-text-input-events";
import {
  type DeletionSnapshot,
  INLINE_NODE_SELECTOR,
  type RichTextImage,
  createImageNode,
  createMentionNode,
  deleteTriggerBeforeCaret,
  findImageNode,
  findMentionNode,
  readPlainText,
  snapshotDeletion,
  updateImageNode,
} from "./rich-text-dom";
import { RichTextEditorContent } from "./rich-text-editor-content";
import {
  type RichTextHoverPreview,
  RichTextImagePreviews,
  type RichTextLightboxState,
} from "./rich-text-image-previews";
import type { RichTextInputProps } from "./rich-text-input-props";

export type { RichTextImage } from "./rich-text-dom";

export interface RichTextInputHandle {
  focus: () => void;
  clear: () => void;
  getValue: () => string;
  insertMention: (mention: MessageMention) => void;
  replaceTriggerWithMention: (
    mention: MessageMention,
    trigger: "@" | "/",
  ) => void;
  insertImage: (image: RichTextImage) => void;
  replaceTriggerWithImage: (image: RichTextImage, trigger: "@" | "/") => void;
  removeImage: (imageId: string) => void;
  removeMention: (mentionId: string) => void;
  getMentions: () => MessageMention[];
  getInlineBlocks: () => ContentBlock[];
}

export const RichTextInput = forwardRef<
  RichTextInputHandle,
  RichTextInputProps
>(function RichTextInput(
  {
    onChange,
    onAtQuery,
    onSlashQuery,
    onInlineBlocksChange,
    onKeyDown: externalOnKeyDown,
    onPaste: externalOnPaste,
    onMentionsChange,
    attachments = [],
    onRemoveAttachment,
    onRetryAttachment,
    placeholder = "Start typing...",
    disabled = false,
    autoFocus = false,
    className = "",
  },
  ref,
) {
  const contenteditable = useContenteditable();
  const rootRef = contenteditable.editorRef;
  const mentionsRef = useRef<MessageMention[]>([]);
  const composingRef = useRef(false);
  const deletionRef = useRef<DeletionSnapshot | null>(null);
  const breaksBeforeDeletionRef = useRef<Set<Element> | null>(null);
  const lastInputRef = useRef<DeletionSnapshot | null>(null);
  const [preview, setPreview] = useState<RichTextHoverPreview | null>(null);
  const [lightbox, setLightbox] = useState<RichTextLightboxState | null>(null);

  const getInlineBlocks = useCallback(() => {
    const root = rootRef.current;
    return serializeInlineBlocks(root, mentionsRef.current);
  }, [rootRef]);

  const mentionTrigger = useMentionTrigger({
    editorRef: rootRef,
    getRange: contenteditable.getSelectionRange,
    onAtQuery,
    onSlashQuery,
  });

  const notifyChange = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    setPreview(null);
    onChange(readPlainText(root));
    onInlineBlocksChange?.(getInlineBlocks());
    mentionTrigger.check(contenteditable.getSelectionRange());
  }, [
    contenteditable,
    getInlineBlocks,
    mentionTrigger,
    onChange,
    onInlineBlocksChange,
    rootRef,
  ]);

  const setMentions = useCallback(
    (next: MessageMention[]) => {
      mentionsRef.current = next;
      onMentionsChange?.(next);
    },
    [onMentionsChange],
  );

  const rangeForInsertion = useCallback(() => {
    return contenteditable.getSelectionRange();
  }, [contenteditable]);

  const insertNodeAtRange = useCallback(
    (node: Node, range: Range) => {
      const root = rootRef.current;
      if (!root || !root.contains(range.commonAncestorContainer)) return;
      range.deleteContents();
      range.insertNode(node);
      const space = document.createTextNode(" ");
      node.parentNode?.insertBefore(space, node.nextSibling);
      const next = document.createRange();
      next.setStart(space, space.length);
      next.collapse(true);
      contenteditable.focus(next);
    },
    [contenteditable, rootRef],
  );

  const insertMentionAtCursor = useCallback(
    (mention: MessageMention, trigger?: "@" | "/") => {
      const range = rangeForInsertion();
      if (!range) return;
      if (trigger) deleteTriggerBeforeCaret(rootRef.current, range, trigger);
      insertNodeAtRange(createMentionNode(mention), range);
      setMentions([...mentionsRef.current, mention]);
      notifyChange();
    },
    [insertNodeAtRange, notifyChange, rangeForInsertion, rootRef, setMentions],
  );

  const insertImageAtCursor = useCallback(
    (image: RichTextImage, trigger?: "@" | "/") => {
      const range = rangeForInsertion();
      if (!range) return;
      if (trigger) deleteTriggerBeforeCaret(rootRef.current, range, trigger);
      const existing = image.assetId
        ? Array.from(
            rootRef.current?.querySelectorAll<HTMLElement>(
              '[data-inline-node="image"]',
            ) ?? [],
          ).find((node) => node.dataset.assetId === image.assetId)
        : null;
      if (existing && trigger) {
        updateImageNode(existing, image);
        existing.remove();
        insertNodeAtRange(existing, range);
      } else {
        insertNodeAtRange(createImageNode(image), range);
      }
      notifyChange();
    },
    [insertNodeAtRange, notifyChange, rangeForInsertion, rootRef],
  );

  useImperativeHandle(
    ref,
    () => ({
      focus: () => contenteditable.focus(),
      clear: () => {
        contenteditable.clear();
        setLightbox(null);
        mentionsRef.current = [];
        onMentionsChange?.([]);
        onChange("");
        onInlineBlocksChange?.([]);
        mentionTrigger.clear();
      },
      getValue: contenteditable.getValue,
      insertMention: (mention) => insertMentionAtCursor(mention),
      replaceTriggerWithMention: (mention, trigger) =>
        insertMentionAtCursor(mention, trigger),
      insertImage: (image) => insertImageAtCursor(image),
      replaceTriggerWithImage: (image, trigger) =>
        insertImageAtCursor(image, trigger),
      removeImage: (imageId) => {
        const node = findImageNode(rootRef.current, imageId);
        const managed = node?.dataset.inlineManaged === "attachment";
        node?.remove();
        if (managed) onRemoveAttachment?.(imageId);
        notifyChange();
      },
      removeMention: (mentionId) => {
        findMentionNode(rootRef.current, mentionId)?.remove();
        setMentions(
          mentionsRef.current.filter((mention) => mention.id !== mentionId),
        );
        notifyChange();
      },
      getMentions: () => mentionsRef.current,
      getInlineBlocks,
    }),
    [
      contenteditable,
      getInlineBlocks,
      insertImageAtCursor,
      insertMentionAtCursor,
      mentionTrigger,
      notifyChange,
      onChange,
      onInlineBlocksChange,
      onMentionsChange,
      onRemoveAttachment,
      rootRef,
      setMentions,
    ],
  );

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const activeElement = document.activeElement;
    const keepFocus =
      activeElement &&
      activeElement !== document.body &&
      !root.contains(activeElement);
    const current = new Set(attachments.map((attachment) => attachment.id));
    let changed = false;
    for (const attachment of attachments) {
      const image = {
        id: attachment.id,
        ...(attachment.assetId ? { assetId: attachment.assetId } : {}),
        url: attachment.url ?? attachment.preview,
        mimeType: attachment.mimeType,
        source: attachment.source,
        ...(attachment.name ? { name: attachment.name } : {}),
        uploading: attachment.uploading,
        ...(attachment.error ? { error: attachment.error } : {}),
        managed: true,
      } satisfies RichTextImage;
      const node = findImageNode(root, attachment.id);
      if (node) updateImageNode(node, image);
      else {
        const range =
          contenteditable.getSelectionRange() ?? document.createRange();
        if (!root.contains(range.commonAncestorContainer)) {
          range.selectNodeContents(root);
          range.collapse(false);
        }
        insertNodeAtRange(createImageNode(image), range);
        changed = true;
      }
    }
    for (const node of Array.from(
      root.querySelectorAll<HTMLElement>(INLINE_NODE_SELECTOR),
    )) {
      if (
        node.dataset.inlineManaged === "attachment" &&
        !current.has(node.dataset.inlineId ?? "")
      ) {
        node.remove();
        changed = true;
      }
    }
    if (keepFocus && activeElement instanceof HTMLElement)
      activeElement.focus();
    if (changed) notifyChange();
  }, [attachments, contenteditable, insertNodeAtRange, notifyChange, rootRef]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const beforeInput = (event: InputEvent) => {
      if (composingRef.current || event.isComposing) return;
      const deletion = event.inputType.startsWith("delete");
      const history =
        event.inputType === "historyUndo" || event.inputType === "historyRedo";
      deletionRef.current = deletion || history ? snapshotDeletion(root) : null;
      breaksBeforeDeletionRef.current = deletion
        ? new Set(root.querySelectorAll("br"))
        : null;
    };
    root.addEventListener("beforeinput", beforeInput);
    return () => root.removeEventListener("beforeinput", beforeInput);
  }, [rootRef]);

  useEffect(() => {
    const remember = () => {
      if (rootRef.current?.contains(document.activeElement))
        contenteditable.rememberSelection();
    };
    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, [contenteditable, rootRef]);

  const { handleClick, handleInput, handleKeyDown, showPreview } =
    useRichTextInputEvents({
      attachments,
      breaksBeforeDeletionRef,
      composingRef,
      contenteditable,
      deletionRef,
      externalOnKeyDown,
      lastInputRef,
      mentionTrigger,
      mentionsRef,
      notifyChange,
      onRemoveAttachment,
      onRetryAttachment,
      preview,
      rootRef,
      setLightbox,
      setMentions,
      setPreview,
    });

  useEffect(() => {
    if (autoFocus) contenteditable.focus();
  }, [autoFocus, contenteditable]);

  return (
    <div className="relative">
      <RichTextEditorContent
        editorRef={rootRef}
        disabled={disabled}
        placeholder={placeholder}
        className={className}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onKeyUp={() => contenteditable.rememberSelection()}
        onCompositionStart={() => {
          composingRef.current = true;
          mentionTrigger.clear();
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
          contenteditable.rememberSelection();
          notifyChange();
        }}
        onMouseUp={() => {
          contenteditable.rememberSelection();
          mentionTrigger.check();
        }}
        onFocus={() => {
          contenteditable.rememberSelection();
          mentionTrigger.check();
        }}
        onBlur={() => {
          contenteditable.rememberSelection();
          setPreview(null);
        }}
        onMouseOver={showPreview}
        onFocusCapture={showPreview}
        onMouseLeave={() => setPreview(null)}
        onClick={handleClick}
        onPaste={(event) => {
          externalOnPaste?.(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          document.execCommand(
            "insertText",
            false,
            event.clipboardData.getData("text/plain"),
          );
        }}
      />
      <RichTextImagePreviews
        preview={preview}
        lightbox={lightbox}
        onCloseLightbox={() => setLightbox(null)}
      />
      <style>
        {
          "[contenteditable][data-placeholder]:empty::before { content: attr(data-placeholder); color: hsl(var(--muted-foreground)); pointer-events: none; position: absolute; }"
        }
      </style>
    </div>
  );
});

RichTextInput.displayName = "RichTextInput";

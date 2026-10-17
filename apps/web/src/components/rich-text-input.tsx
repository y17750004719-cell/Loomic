"use client";

import type { ContentBlock, MessageMention } from "@loomic/shared";
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ImageAttachmentState } from "../hooks/use-image-attachments";
import { useContenteditable } from "../hooks/use-contenteditable";
import { useMentionTrigger } from "../hooks/use-mention-trigger";
import { serializeInlineBlocks } from "../hooks/use-inline-blocks";
import { RichTextEditorContent } from "./rich-text-editor-content";
import { ImageLightbox } from "./chat/image-lightbox";
import {
  INLINE_NODE_SELECTOR,
  createImageNode,
  createMentionNode,
  deleteTriggerBeforeCaret,
  findImageNode,
  findMentionNode,
  isRangeAtEnd,
  previousAtomicSibling,
  readPlainText,
  removeDeletionPlaceholder,
  snapshotDeletion,
  trailingAtomicSibling,
  updateImageNode,
  extractMentionFromNode,
  type DeletionSnapshot,
  type RichTextImage,
} from "./rich-text-dom";

export type { RichTextImage } from "./rich-text-dom";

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
  // value prop removed - this is an uncontrolled component with DOM as source of truth
  // Use ref.getValue() to read current value, ref.clear() to reset
  onChange: (value: string) => void;
  onAtQuery?: ((query: string | null) => void) | undefined;
  onSlashQuery?: ((query: string | null) => void) | undefined;
  onInlineBlocksChange?: ((blocks: ContentBlock[]) => void) | undefined;
  onKeyDown?: ((e: React.KeyboardEvent) => void) | undefined;
  onPaste?: ((e: React.ClipboardEvent) => void) | undefined;
  onMentionsChange?: ((mentions: MessageMention[]) => void) | undefined;
  attachments?: ImageAttachmentState[] | undefined;
  onRemoveAttachment?: ((id: string) => void) | undefined;
  onRetryAttachment?: ((id: string) => void) | undefined;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}

type HoverPreview = { src: string; label: string; x: number; y: number; above: boolean };
type LightboxState = { src: string; label: string };

export const RichTextInput = forwardRef<RichTextInputHandle, RichTextInputProps>(function RichTextInput(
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
  const [preview, setPreview] = useState<HoverPreview | null>(null);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);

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
  }, [contenteditable, getInlineBlocks, mentionTrigger, onChange, onInlineBlocksChange, rootRef]);

  const setMentions = useCallback((next: MessageMention[]) => {
    mentionsRef.current = next;
    onMentionsChange?.(next);
  }, [onMentionsChange]);

  const rangeForInsertion = useCallback(() => {
    return contenteditable.getSelectionRange();
  }, [contenteditable]);

  const insertNodeAtRange = useCallback((node: Node, range: Range) => {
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
  }, [contenteditable, rootRef]);

  const insertMentionAtCursor = useCallback((mention: MessageMention, trigger?: "@" | "/") => {
    const range = rangeForInsertion();
    if (!range) return;
    if (trigger) deleteTriggerBeforeCaret(rootRef.current, range, trigger);
    insertNodeAtRange(createMentionNode(mention), range);
    setMentions([...mentionsRef.current, mention]);
    notifyChange();
  }, [insertNodeAtRange, notifyChange, rangeForInsertion, rootRef, setMentions]);

  const insertImageAtCursor = useCallback((image: RichTextImage, trigger?: "@" | "/") => {
    const range = rangeForInsertion();
    if (!range) return;
    if (trigger) deleteTriggerBeforeCaret(rootRef.current, range, trigger);
    const existing = image.assetId ? Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[data-inline-node="image"]') ?? []).find((node) => node.dataset.assetId === image.assetId) : null;
    if (existing && trigger) {
      updateImageNode(existing, image);
      existing.remove();
      insertNodeAtRange(existing, range);
    } else {
      insertNodeAtRange(createImageNode(image), range);
    }
    notifyChange();
  }, [contenteditable, insertNodeAtRange, notifyChange, rangeForInsertion, rootRef]);

  useImperativeHandle(ref, () => ({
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
    replaceTriggerWithMention: (mention, trigger) => insertMentionAtCursor(mention, trigger),
    insertImage: (image) => insertImageAtCursor(image),
    replaceTriggerWithImage: (image, trigger) => insertImageAtCursor(image, trigger),
    removeImage: (imageId) => {
      const node = findImageNode(rootRef.current, imageId);
      const managed = node?.dataset.inlineManaged === "attachment";
      node?.remove();
      if (managed) onRemoveAttachment?.(imageId);
      notifyChange();
    },
    removeMention: (mentionId) => {
      findMentionNode(rootRef.current, mentionId)?.remove();
      setMentions(mentionsRef.current.filter((mention) => mention.id !== mentionId));
      notifyChange();
    },
    getMentions: () => mentionsRef.current,
    getInlineBlocks,
  }), [contenteditable, getInlineBlocks, insertImageAtCursor, insertMentionAtCursor, mentionTrigger, notifyChange, onChange, onInlineBlocksChange, onRemoveAttachment, rootRef, setMentions]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const activeElement = document.activeElement;
    const keepFocus = activeElement && activeElement !== document.body && !root.contains(activeElement);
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
        const range = contenteditable.getSelectionRange() ?? document.createRange();
        if (!root.contains(range.commonAncestorContainer)) {
          range.selectNodeContents(root);
          range.collapse(false);
        }
        insertNodeAtRange(createImageNode(image), range);
        changed = true;
      }
    }
    for (const node of Array.from(root.querySelectorAll<HTMLElement>(INLINE_NODE_SELECTOR))) {
      if (node.dataset.inlineManaged === "attachment" && !current.has(node.dataset.inlineId ?? "")) {
        node.remove();
        changed = true;
      }
    }
    if (keepFocus && activeElement instanceof HTMLElement) activeElement.focus();
    if (changed) notifyChange();
  }, [attachments, contenteditable, insertNodeAtRange, notifyChange, rootRef]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const beforeInput = (event: InputEvent) => {
      if (composingRef.current || event.isComposing) return;
      const deletion = event.inputType.startsWith("delete");
      const history = event.inputType === "historyUndo" || event.inputType === "historyRedo";
      deletionRef.current = deletion || history ? snapshotDeletion(root) : null;
      breaksBeforeDeletionRef.current = deletion ? new Set(root.querySelectorAll("br")) : null;
    };
    root.addEventListener("beforeinput", beforeInput);
    return () => root.removeEventListener("beforeinput", beforeInput);
  }, [rootRef]);

  useEffect(() => {
    const remember = () => {
      if (rootRef.current?.contains(document.activeElement)) contenteditable.rememberSelection();
    };
    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, [contenteditable, rootRef]);

  useEffect(() => {
    rootRef.current?.setAttribute("placeholder", placeholder);
  }, [placeholder, rootRef]);

  const handleInput = useCallback((event: React.FormEvent<HTMLDivElement>) => {
    if (!composingRef.current) {
      const inputType = (event.nativeEvent as InputEvent).inputType;
      const before = deletionRef.current ?? ((inputType === "historyUndo" || inputType === "historyRedo") ? lastInputRef.current : null);
      removeDeletionPlaceholder(rootRef.current, before);
      const onlyChild = rootRef.current?.childNodes.length === 1 ? rootRef.current.firstChild : null;
      if (onlyChild instanceof HTMLBRElement && breaksBeforeDeletionRef.current && !breaksBeforeDeletionRef.current.has(onlyChild)) onlyChild.remove();
      deletionRef.current = null;
      breaksBeforeDeletionRef.current = null;
      lastInputRef.current = rootRef.current ? snapshotDeletion(rootRef.current) : null;
    }
    for (const attachment of attachments) {
      if (!findImageNode(rootRef.current, attachment.id)) onRemoveAttachment?.(attachment.id);
    }
    const root = rootRef.current;
    if (root) {
      // Bidirectional sync: rebuild mentions from DOM to support undo/redo
      const domMentionNodes = Array.from(
        root.querySelectorAll<HTMLElement>('[data-inline-node="mention"]')
      );

      const nextMentions = domMentionNodes
        .map(node => extractMentionFromNode(node))
        .filter((mention): mention is MessageMention => mention !== null);

      // Update if count differs OR order/ids changed
      const changed =
        nextMentions.length !== mentionsRef.current.length ||
        !nextMentions.every((m, i) =>
          m.id === mentionsRef.current[i]?.id &&
          m.mentionType === mentionsRef.current[i]?.mentionType
        );

      if (changed) setMentions(nextMentions);
    }
    contenteditable.rememberSelection();
    notifyChange();
  }, [attachments, contenteditable, notifyChange, onRemoveAttachment, rootRef, setMentions]);

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    setPreview(null);
    if (composingRef.current || event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { mentionTrigger.clear(); return; }
    if (event.key === "Backspace") {
      const focused = (event.target as HTMLElement).closest<HTMLElement>(INLINE_NODE_SELECTOR);
      const range = contenteditable.getSelectionRange();
      const previous = focused ?? (range?.collapsed ? previousAtomicSibling(range) ?? (isRangeAtEnd(range, rootRef.current) ? trailingAtomicSibling(rootRef.current) : null) : null);
      if (previous) {
        event.preventDefault();
        const mentionId = previous.dataset.mentionId;
        const attachmentId = previous.dataset.inlineManaged === "attachment" ? previous.dataset.inlineId : undefined;
        previous.remove();
        if (mentionId) setMentions(mentionsRef.current.filter((item) => item.id !== mentionId));
        if (attachmentId) onRemoveAttachment?.(attachmentId);
        notifyChange();
        return;
      }
    }
    contenteditable.rememberSelection();
    externalOnKeyDown?.(event);
  }, [contenteditable, externalOnKeyDown, mentionTrigger, notifyChange, onRemoveAttachment, rootRef, setMentions]);

  const handleClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-inline-action]");
    if (target) {
      const id = target.dataset.inlineId;
      if (!id) return;
      event.preventDefault();
      event.stopPropagation();
      if (target.dataset.inlineAction === "remove") {
        findImageNode(rootRef.current, id)?.remove();
        onRemoveAttachment?.(id);
        notifyChange();
      } else if (target.dataset.inlineAction === "retry") onRetryAttachment?.(id);
      return;
    }

    const image = (event.target as HTMLElement).closest<HTMLElement>("[data-inline-preview-src]");
    if (!image?.dataset.inlinePreviewSrc) return;
    event.preventDefault();
    setPreview(null);
    setLightbox({
      src: image.dataset.inlinePreviewSrc,
      label: image.dataset.inlinePreviewLabel ?? "Image",
    });
  }, [notifyChange, onRemoveAttachment, onRetryAttachment, rootRef]);

  const showPreview = useCallback((event: React.MouseEvent<HTMLDivElement> | React.FocusEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-inline-preview-src]");
    if (!target || target.closest("[data-inline-action]")) return;
    const rect = target.getBoundingClientRect();
    const above = rect.top >= window.innerHeight - rect.bottom;
    setPreview({ src: target.dataset.inlinePreviewSrc ?? "", label: target.dataset.inlinePreviewLabel ?? "Image", x: rect.left + rect.width / 2, y: above ? rect.top - 8 : rect.bottom + 8, above });
  }, []);

  useEffect(() => {
    if (!preview) return;
    const close = () => setPreview(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [preview]);

  useEffect(() => { if (autoFocus) contenteditable.focus(); }, [autoFocus, contenteditable]);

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
        onCompositionStart={() => { composingRef.current = true; mentionTrigger.clear(); }}
        onCompositionEnd={() => { composingRef.current = false; contenteditable.rememberSelection(); notifyChange(); }}
        onMouseUp={() => { contenteditable.rememberSelection(); mentionTrigger.check(); }}
        onFocus={() => { contenteditable.rememberSelection(); mentionTrigger.check(); }}
        onBlur={() => { contenteditable.rememberSelection(); setPreview(null); }}
        onMouseOver={showPreview}
        onFocusCapture={showPreview}
        onMouseLeave={() => setPreview(null)}
        onClick={handleClick}
        onPaste={(event) => {
          externalOnPaste?.(event);
          if (event.defaultPrevented) return;
          event.preventDefault();
          document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
        }}
      />
      {preview && createPortal(
        <div role="tooltip" className="pointer-events-none fixed z-[1500] rounded-lg border border-border bg-card p-1.5 shadow-xl" style={{ left: preview.x, top: preview.above ? preview.y : undefined, bottom: preview.above ? undefined : `${window.innerHeight - preview.y}px`, transform: preview.above ? "translate(-50%, -100%)" : "translate(-50%, 0)" }}>
          <img src={preview.src} alt={preview.label} className="max-h-[260px] max-w-[300px] rounded-md object-contain" />
        </div>,
        document.body,
      )}
      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          alt={lightbox.label}
          onClose={() => setLightbox(null)}
        />
      )}
      <style>{`[contenteditable][data-placeholder]:empty::before { content: attr(data-placeholder); color: hsl(var(--muted-foreground)); pointer-events: none; position: absolute; }`}</style>
    </div>
  );
});

RichTextInput.displayName = "RichTextInput";

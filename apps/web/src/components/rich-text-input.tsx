"use client";

import type { ContentBlock, MessageMention } from "@loomic/shared";
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import type { ImageAttachmentState } from "../hooks/use-image-attachments";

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
  attachments?: ImageAttachmentState[];
  onRemoveAttachment?: (id: string) => void;
  onRetryAttachment?: (id: string) => void;
  placeholder?: string;
  className?: string;
}

type HoverPreviewState = {
  src: string;
  label: string;
  x: number;
  y: number;
  above: boolean;
};

type DeletionSnapshot = {
  pill: HTMLElement;
  linePrefix: string;
  breaks: Set<Element>;
};

const INLINE_NODE_SELECTOR = "[data-inline-node]";

export const RichTextInput = forwardRef<RichTextInputHandle, RichTextInputProps>(
  function RichTextInput(
    {
      value: _value,
      onChange,
      onAtQuery,
      onSlashQuery,
      onInlineBlocksChange,
      onKeyDown,
      onPaste,
      onMentionsChange,
      attachments = [],
      onRemoveAttachment,
      onRetryAttachment,
      placeholder = "Start typing...",
      className = "",
    },
    ref,
  ) {
    const editableRef = useRef<HTMLDivElement>(null);
    const savedRangeRef = useRef<Range | null>(null);
    const mentionsRef = useRef<MessageMention[]>([]);
    const composingRef = useRef(false);
    const deletionRef = useRef<DeletionSnapshot | null>(null);
    const breaksBeforeDeletionRef = useRef<Set<Element> | null>(null);
    const lastInputRef = useRef<DeletionSnapshot | null>(null);
    const [preview, setPreview] = useState<HoverPreviewState | null>(null);

    const reportQueries = useCallback((range: Range | null) => {
      if (composingRef.current) return;
      const root = editableRef.current;
      onAtQuery?.(range ? triggerBeforeCaret(root, range, "@")?.query ?? null : null);
      onSlashQuery?.(range ? triggerBeforeCaret(root, range, "/")?.query ?? null : null);
    }, [onAtQuery, onSlashQuery]);

    const setMentions = useCallback(
      (next: MessageMention[]) => {
        mentionsRef.current = next;
        onMentionsChange?.(next);
      },
      [onMentionsChange],
    );

    const getInlineBlocks = useCallback((): ContentBlock[] => {
      const root = editableRef.current;
      if (!root) return [];
      const blocks: ContentBlock[] = [];
      for (const node of Array.from(root.childNodes)) {
        appendBlocks(node, blocks, mentionsRef.current);
      }
      return blocks;
    }, []);

    const notifyChange = useCallback(() => {
      setPreview(null);
      const root = editableRef.current;
      if (!root) return;
      const blocks = getInlineBlocks();
      onChange(readPlainText(root));
      onInlineBlocksChange?.(blocks);
      reportQueries(savedRangeRef.current);
    }, [getInlineBlocks, onChange, onInlineBlocksChange, reportQueries]);

    const rememberSelection = useCallback(() => {
      const root = editableRef.current;
      const selection = window.getSelection();
      if (!root || !selection || selection.rangeCount === 0) return;
      const range = selection.getRangeAt(0);
      if (root.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange();
        if (root.contains(document.activeElement)) reportQueries(range);
      }
    }, [reportQueries]);

    useEffect(() => {
      document.addEventListener("selectionchange", rememberSelection);
      return () => document.removeEventListener("selectionchange", rememberSelection);
    }, [rememberSelection]);

    useEffect(() => {
      const root = editableRef.current;
      if (!root) return;
      // React's synthetic beforeinput does not report native deletion inputTypes.
      const beforeInput = (event: InputEvent) => {
        if (composingRef.current || event.isComposing) return;
        const isDeletion = event.inputType.startsWith("delete");
        const isHistory = event.inputType === "historyUndo" || event.inputType === "historyRedo";
        deletionRef.current = isDeletion || isHistory ? snapshotDeletion(root) : null;
        breaksBeforeDeletionRef.current = isDeletion ? new Set(root.querySelectorAll("br")) : null;
      };
      root.addEventListener("beforeinput", beforeInput);
      return () => root.removeEventListener("beforeinput", beforeInput);
    }, []);

    const rangeForInsertion = useCallback(() => {
      const root = editableRef.current;
      if (!root) return null;
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        if (root.contains(range.commonAncestorContainer)) return range.cloneRange();
      }
      if (
        savedRangeRef.current &&
        root.contains(savedRangeRef.current.commonAncestorContainer)
      ) {
        return savedRangeRef.current.cloneRange();
      }
      const range = document.createRange();
      range.selectNodeContents(root);
      range.collapse(false);
      return range;
    }, []);

    const focusAtRange = useCallback((range: Range) => {
      const root = editableRef.current;
      if (!root || !root.contains(range.commonAncestorContainer)) return;
      root.focus({ preventScroll: true });
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      savedRangeRef.current = range.cloneRange();
    }, []);

    const insertNodeAtRange = useCallback((node: Node, range: Range) => {
      const root = editableRef.current;
      if (!root || !root.contains(range.commonAncestorContainer)) return;
      range.deleteContents();
      range.insertNode(node);
      const space = document.createTextNode(" ");
      node.parentNode?.insertBefore(space, node.nextSibling);
      range.setStart(space, space.length);
      range.collapse(true);
      focusAtRange(range);
    }, [focusAtRange]);

    const insertMentionAtCursor = useCallback(
      (mention: MessageMention, trigger?: "@" | "/") => {
        const range = rangeForInsertion();
        if (!range) return;
        if (trigger) deleteTriggerBeforeCaret(editableRef.current, range, trigger);
        insertNodeAtRange(createMentionNode(mention), range);
        setMentions([...mentionsRef.current, mention]);
        notifyChange();
      },
      [insertNodeAtRange, notifyChange, rangeForInsertion, setMentions],
    );

    const insertImageAtCursor = useCallback(
      (image: RichTextImage) => {
        const range = rangeForInsertion();
        if (!range) return;
        insertNodeAtRange(createImageNode(image), range);
        notifyChange();
      },
      [insertNodeAtRange, notifyChange, rangeForInsertion],
    );

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          const range = rangeForInsertion();
          if (range) focusAtRange(range);
        },
        clear: () => {
          setPreview(null);
          editableRef.current?.replaceChildren();
          savedRangeRef.current = null;
          deletionRef.current = null;
          breaksBeforeDeletionRef.current = null;
          lastInputRef.current = null;
          setMentions([]);
          onChange("");
          onInlineBlocksChange?.([]);
          reportQueries(null);
        },
        getValue: () => (editableRef.current ? readPlainText(editableRef.current) : ""),
        insertMention: (mention) => insertMentionAtCursor(mention),
        replaceTriggerWithMention: (mention, trigger) =>
          insertMentionAtCursor(mention, trigger),
        insertImage: insertImageAtCursor,
        replaceTriggerWithImage: (image, trigger) => {
          const range = rangeForInsertion();
          if (!range) return;
          deleteTriggerBeforeCaret(editableRef.current, range, trigger);
          const node = findImageNode(editableRef.current, image.id) ?? createImageNode(image);
          updateImageNode(node, image);
          insertNodeAtRange(node, range);
          notifyChange();
        },
        removeImage: (imageId) => {
          findImageNode(editableRef.current, imageId)?.remove();
          notifyChange();
        },
        removeMention: (mentionId) => {
          findMentionNode(editableRef.current, mentionId)?.remove();
          setMentions(mentionsRef.current.filter((mention) => mention.id !== mentionId));
          notifyChange();
        },
        getMentions: () => mentionsRef.current,
        getInlineBlocks,
      }),
      [
        focusAtRange,
        getInlineBlocks,
        insertImageAtCursor,
        insertMentionAtCursor,
        notifyChange,
        onChange,
        onInlineBlocksChange,
        rangeForInsertion,
        reportQueries,
        setMentions,
      ],
    );

    useEffect(() => {
      const root = editableRef.current;
      if (!root) return;
      const current = new Set(attachments.map((attachment) => attachment.id));
      let changed = false;
      for (const attachment of attachments) {
        const node = findImageNode(root, attachment.id);
        if (node) {
          updateImageNode(node, toRichTextImage(attachment));
        } else {
          root.appendChild(createImageNode(toRichTextImage(attachment)));
          root.appendChild(document.createTextNode(" "));
          changed = true;
        }
      }
      for (const node of Array.from(root.querySelectorAll<HTMLElement>(INLINE_NODE_SELECTOR))) {
        if (
          node.dataset.inlineManaged === "attachment" &&
          !current.has(node.dataset.inlineId ?? "")
        ) {
          node.remove();
          changed = true;
        }
      }
      if (changed) notifyChange();
    }, [attachments, notifyChange]);

    useEffect(() => {
      if (!preview) return;
      const close = () => setPreview(null);
      window.addEventListener("scroll", close, true);
      window.addEventListener("resize", close);
      window.addEventListener("blur", close);
      return () => {
        window.removeEventListener("scroll", close, true);
        window.removeEventListener("resize", close);
        window.removeEventListener("blur", close);
      };
    }, [preview]);

    const handleMouseOver = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest("[data-inline-action]")) {
        setPreview(null);
        return;
      }
      const target = (event.target as HTMLElement).closest<HTMLElement>(
        "[data-inline-preview-src]",
      );
      if (!target || !editableRef.current?.contains(target)) return;
      const rect = target.getBoundingClientRect();
      const above = rect.top >= window.innerHeight - rect.bottom;
      setPreview({
        src: target.dataset.inlinePreviewSrc ?? "",
        label: target.dataset.inlinePreviewLabel ?? "Image",
        x: rect.left + rect.width / 2,
        y: above ? rect.top - 8 : rect.bottom + 8,
        above,
      });
    }, []);

    const handleFocusPreview = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
      if ((event.target as HTMLElement).closest("[data-inline-action]")) {
        setPreview(null);
        return;
      }
      const target = (event.target as HTMLElement).closest<HTMLElement>(
        "[data-inline-preview-src]",
      );
      if (!target || !editableRef.current?.contains(target)) return;
      const rect = target.getBoundingClientRect();
      const above = rect.top >= window.innerHeight - rect.bottom;
      setPreview({
        src: target.dataset.inlinePreviewSrc ?? "",
        label: target.dataset.inlinePreviewLabel ?? "Image",
        x: rect.left + rect.width / 2,
        y: above ? rect.top - 8 : rect.bottom + 8,
        above,
      });
    }, []);

    const handleFocus = useCallback(
      (event: React.FocusEvent<HTMLDivElement>) => {
        rememberSelection();
        handleFocusPreview(event);
      },
      [handleFocusPreview, rememberSelection],
    );

    const handleMouseOut = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
      const from = (event.target as HTMLElement).closest<HTMLElement>(
        "[data-inline-preview-src]",
      );
      const related = event.relatedTarget;
      const to = related instanceof HTMLElement
        ? related.closest<HTMLElement>("[data-inline-preview-src]")
        : null;
      if (from && from !== to) setPreview(null);
    }, []);

    const handleClick = useCallback(
      (event: React.MouseEvent<HTMLDivElement>) => {
        const target = (event.target as HTMLElement).closest<HTMLElement>(
          "[data-inline-action]",
        );
        if (!target) return;
        const id = target.dataset.inlineId;
        if (!id) return;
        event.preventDefault();
        event.stopPropagation();
        setPreview(null);
        if (target.dataset.inlineAction === "remove") {
          findImageNode(editableRef.current, id)?.remove();
          onRemoveAttachment?.(id);
          notifyChange();
        }
        if (target.dataset.inlineAction === "retry") onRetryAttachment?.(id);
      },
      [notifyChange, onRemoveAttachment, onRetryAttachment],
    );

    const handleKeyDown = useCallback(
      (event: React.KeyboardEvent<HTMLDivElement>) => {
        setPreview(null);
        if (composingRef.current || event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          reportQueries(null);
          return;
        }
        if (event.key === "Backspace") {
          const focusedNode = (event.target as HTMLElement).closest<HTMLElement>(
            INLINE_NODE_SELECTOR,
          );
          if (focusedNode && editableRef.current?.contains(focusedNode)) {
            event.preventDefault();
            const mentionId = focusedNode.dataset.mentionId;
            const attachmentId = focusedNode.dataset.inlineManaged === "attachment"
              ? focusedNode.dataset.inlineId
              : undefined;
            focusedNode.remove();
            if (mentionId) setMentions(mentionsRef.current.filter((m) => m.id !== mentionId));
            if (attachmentId) onRemoveAttachment?.(attachmentId);
            notifyChange();
            return;
          }
          const selection = window.getSelection();
          if (selection && selection.rangeCount > 0 && selection.isCollapsed) {
            const range = selection.getRangeAt(0);
            const previous =
              previousAtomicSibling(range) ??
              (isRangeAtEnd(range, editableRef.current)
                ? trailingAtomicSibling(editableRef.current)
                : null);
            if (previous) {
              event.preventDefault();
              const mentionId = previous.dataset.mentionId;
              const attachmentId = previous.dataset.inlineManaged === "attachment"
                ? previous.dataset.inlineId
                : undefined;
              previous.remove();
              if (mentionId) setMentions(mentionsRef.current.filter((m) => m.id !== mentionId));
              if (attachmentId) onRemoveAttachment?.(attachmentId);
              notifyChange();
              return;
            }
          }
        }
        rememberSelection();
        onKeyDown?.(event);
      },
      [notifyChange, onKeyDown, onRemoveAttachment, rememberSelection, reportQueries, setMentions],
    );

    const handleInput = useCallback((event: React.FormEvent<HTMLDivElement>) => {
      if (!composingRef.current) {
        const inputType = (event.nativeEvent as InputEvent).inputType;
        // Chromium can omit beforeinput when replaying grouped undo/redo commands.
        const before = deletionRef.current ??
          (inputType === "historyUndo" || inputType === "historyRedo" ? lastInputRef.current : null);
        removeDeletionPlaceholder(editableRef.current, before);
        const root = editableRef.current;
        const onlyChild = root?.childNodes.length === 1 ? root.firstChild : null;
        // Discard a newly created empty-editor caret placeholder, never an existing newline.
        if (onlyChild instanceof HTMLBRElement && breaksBeforeDeletionRef.current && !breaksBeforeDeletionRef.current.has(onlyChild)) {
          onlyChild.remove();
        }
        breaksBeforeDeletionRef.current = null;
        deletionRef.current = null;
        lastInputRef.current = editableRef.current ? snapshotDeletion(editableRef.current) : null;
      }
      for (const attachment of attachments) {
        if (!findImageNode(editableRef.current, attachment.id)) onRemoveAttachment?.(attachment.id);
      }
      rememberSelection();
      notifyChange();
    }, [attachments, notifyChange, onRemoveAttachment, rememberSelection]);

    const handlePaste = useCallback((event: React.ClipboardEvent) => {
      onPaste?.(event);
      if (event.defaultPrevented) return;
      event.preventDefault();
      document.execCommand("insertText", false, event.clipboardData.getData("text/plain"));
    }, [onPaste]);

    useEffect(() => {
      editableRef.current?.setAttribute("placeholder", placeholder);
    }, [placeholder]);

    return (
      <div className="relative">
        <div
          ref={editableRef}
          contentEditable
          role="textbox"
          aria-multiline="true"
          suppressContentEditableWarning
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onKeyUp={(event) => {
            if (event.key !== "Escape") rememberSelection();
          }}
          onCompositionStart={() => {
            deletionRef.current = editableRef.current
              ? snapshotDeletion(editableRef.current)
              : null;
            reportQueries(null);
            composingRef.current = true;
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
            removeDeletionPlaceholder(editableRef.current, deletionRef.current);
            deletionRef.current = null;
            lastInputRef.current = editableRef.current ? snapshotDeletion(editableRef.current) : null;
            rememberSelection();
            notifyChange();
          }}
          onMouseUp={rememberSelection}
          onFocus={handleFocus}
          onBlur={() => {
            rememberSelection();
            setPreview(null);
          }}
          onMouseOver={handleMouseOver}
          onMouseOut={handleMouseOut}
          onMouseLeave={() => setPreview(null)}
          onClick={handleClick}
          onPaste={handlePaste}
          data-placeholder={placeholder}
          className={`min-h-[48px] max-h-60 overflow-y-auto resize-none bg-transparent px-1 text-sm leading-[1.8] text-foreground focus:outline-none [&::-webkit-scrollbar]:hidden ${className}`}
          style={{ scrollbarWidth: "none" }}
        />
        {preview && <InlineHoverPreview preview={preview} />}
        <style>{`
          [contenteditable][data-placeholder]:empty:before {
            content: attr(data-placeholder);
            color: hsl(var(--muted-foreground));
            pointer-events: none;
            position: absolute;
          }
        `}</style>
      </div>
    );
  },
);

function snapshotDeletion(root: HTMLDivElement): DeletionSnapshot | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return null;
  for (const pill of Array.from(root.querySelectorAll<HTMLElement>(INLINE_NODE_SELECTOR))) {
    const prefix = document.createRange();
    prefix.selectNodeContents(root);
    prefix.setEndBefore(pill);
    if (range.compareBoundaryPoints(Range.END_TO_END, prefix) > 0) continue;
    const text = readPlainText(prefix.cloneContents(), "\ufffc");
    const lineStart = Math.max(text.lastIndexOf("\n"), text.lastIndexOf("\ufffc")) + 1;
    if (lineStart === text.length) return null;
    return {
      pill,
      linePrefix: text.slice(0, lineStart),
      breaks: new Set(root.querySelectorAll("br, div, p")),
    };
  }
  return null;
}

function removeDeletionPlaceholder(root: HTMLDivElement | null, before: DeletionSnapshot | null) {
  if (!root || !before || !root.contains(before.pill)) return;
  const prefix = document.createRange();
  prefix.selectNodeContents(root);
  prefix.setEndBefore(before.pill);
  const fragment = prefix.cloneContents();
  const text = readPlainText(fragment, "\ufffc");
  if (!text.startsWith(before.linePrefix) || !/^\n+$/.test(text.slice(before.linePrefix.length))) return;

  const originals = Array.from(root.querySelectorAll("br, div, p"))
    .filter((node) => prefix.intersectsNode(node));
  const clones = Array.from(fragment.querySelectorAll("br, div, p"));
  if (originals.length !== clones.length) return;
  const added = originals.filter((node) => !before.breaks.has(node));
  for (let i = clones.length - 1; i >= 0; i--) {
    if (!before.breaks.has(originals[i]!)) unwrapBreak(clones[i]!);
  }
  // Only remove new filler nodes when the original line boundaries survive exactly.
  if (!added.length || readPlainText(fragment, "\ufffc") !== before.linePrefix) return;
  for (const node of added.reverse()) unwrapBreak(node);
  if (root.contains(document.activeElement)) {
    const range = document.createRange();
    range.setStartBefore(before.pill);
    range.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
}

function unwrapBreak(node: Element) {
  if (node.tagName === "BR") node.remove();
  else node.replaceWith(...Array.from(node.childNodes));
}

function InlineHoverPreview({ preview }: { preview: HoverPreviewState }) {
  const [loadError, setLoadError] = useState(false);
  useEffect(() => setLoadError(false), [preview.src]);
  if (!preview.src || typeof document === "undefined") return null;
  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[1500] rounded-lg border border-border bg-card p-1.5 shadow-xl"
      style={{
        left: preview.x,
        top: preview.above ? preview.y : undefined,
        bottom: preview.above ? undefined : `${window.innerHeight - preview.y}px`,
        transform: preview.above ? "translate(-50%, -100%)" : "translate(-50%, 0)",
      }}
    >
      {loadError ? (
        <span className="flex h-24 w-32 items-center justify-center rounded-md bg-muted text-muted-foreground" aria-label="Image unavailable">
          <svg aria-hidden="true" className="h-7 w-7 opacity-50" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Z" />
          </svg>
        </span>
      ) : (
        <img
          src={preview.src}
          alt={preview.label}
          onError={() => setLoadError(true)}
          className="max-h-[260px] max-w-[300px] rounded-md object-contain"
        />
      )}
    </div>,
    document.body,
  );
}

function createMentionNode(mention: MessageMention): HTMLSpanElement {
  const node = document.createElement("span");
  node.contentEditable = "false";
  node.tabIndex = 0;
  node.setAttribute("aria-label", mention.label);
  node.dataset.inlineNode = "mention";
  node.dataset.mentionId = mention.id;
  node.dataset.mentionType = mention.mentionType;
  node.className = mention.mentionType === "skill"
    ? "inline-flex h-[23px] items-center gap-1 rounded-md px-0.5 align-middle text-[13px] font-medium text-blue-600 cursor-default dark:text-blue-300"
    : "inline-flex h-[23px] items-center gap-1 rounded-full border border-border bg-card px-1.5 align-middle text-[13px] text-foreground cursor-default";

  if (mention.mentionType === "brand-kit-asset" && mention.fileUrl) {
    const image = document.createElement("img");
    image.src = mention.fileUrl;
    image.alt = "";
    image.draggable = false;
    image.className = "h-5 w-5 shrink-0 rounded object-cover";
    node.appendChild(image);
    node.dataset.inlinePreviewSrc = mention.fileUrl;
    node.dataset.inlinePreviewLabel = mention.label;
  } else if (mention.mentionType === "skill") {
    node.appendChild(createSkillIcon());
  }

  const label = document.createElement("span");
  label.dataset.inlineLabel = "true";
  label.textContent = mention.label;
  label.className = "max-w-[130px] truncate leading-none";
  node.appendChild(label);
  return node;
}

function createImageNode(image: RichTextImage): HTMLSpanElement {
  const node = document.createElement("span");
  node.contentEditable = "false";
  node.tabIndex = 0;
  node.setAttribute("aria-label", image.name ?? "Image");
  node.dataset.inlineNode = "image";
  node.dataset.inlineId = image.id;
  node.dataset.inlineManaged = image.managed ? "attachment" : "direct";
  node.className = "group relative inline-flex h-[23px] max-w-[170px] items-center gap-1 rounded-md border border-muted-foreground/70 bg-card px-1 align-middle text-[12px] text-foreground";
  setImageData(node, image);

  const thumb = document.createElement("img");
  thumb.dataset.inlineThumb = "true";
  if (image.url) thumb.src = image.url;
  thumb.alt = image.name ?? "Image";
  thumb.draggable = false;
  thumb.className = "h-[18px] w-[18px] shrink-0 rounded-sm object-cover";
  node.appendChild(thumb);
  attachImageErrorHandler(thumb);

  const label = document.createElement("span");
  label.dataset.inlineLabel = "true";
  label.textContent = image.name ?? "Image";
  label.className = "max-w-[120px] truncate leading-none";
  node.appendChild(label);

  if (image.uploading) {
    const spinner = document.createElement("span");
    spinner.dataset.inlineStatus = "true";
    spinner.className = "ml-0.5 h-3 w-3 animate-spin rounded-full border border-muted-foreground/30 border-t-foreground";
    node.appendChild(spinner);
  } else if (image.error) {
    appendRetryButton(node, image);
  }

  const remove = document.createElement("button");
  remove.type = "button";
  remove.dataset.inlineAction = "remove";
  remove.dataset.inlineId = image.id;
  remove.setAttribute("aria-label", `Remove ${image.name ?? "image"}`);
  remove.textContent = "×";
  remove.className = "absolute -right-2 -top-2 hidden h-4 w-4 cursor-pointer items-center justify-center rounded-full bg-primary text-[11px] leading-none text-primary-foreground group-hover:inline-flex";
  node.appendChild(remove);
  return node;
}

function appendRetryButton(node: HTMLElement, image: RichTextImage) {
  const retry = document.createElement("button");
  retry.type = "button";
  retry.dataset.inlineAction = "retry";
  retry.dataset.inlineId = image.id;
  if (image.error) retry.title = image.error;
  retry.textContent = "↻";
  retry.className = "ml-0.5 cursor-pointer text-[13px] text-destructive";
  node.appendChild(retry);
}

function updateImageNode(node: HTMLElement, image: RichTextImage) {
  setImageData(node, image);
  node.setAttribute("aria-label", image.name ?? "Image");
  node.querySelector('[data-inline-action="remove"]')?.setAttribute("aria-label", `Remove ${image.name ?? "image"}`);
  const thumb = node.querySelector<HTMLImageElement>("[data-inline-thumb]");
  if (thumb) {
    delete thumb.dataset.inlineImageError;
    thumb.classList.remove("bg-muted");
    if (image.url) thumb.src = image.url;
    else thumb.removeAttribute("src");
    thumb.alt = image.name ?? "Image";
  }
  const label = node.querySelector<HTMLElement>("[data-inline-label]");
  if (label) label.textContent = image.name ?? "Image";
  const status = node.querySelector<HTMLElement>("[data-inline-status]");
  if (image.uploading && !status) {
    const spinner = document.createElement("span");
    spinner.dataset.inlineStatus = "true";
    spinner.className = "ml-0.5 h-3 w-3 animate-spin rounded-full border border-muted-foreground/30 border-t-foreground";
    node.appendChild(spinner);
  } else if (!image.uploading) {
    status?.remove();
  }
  const retry = node.querySelector<HTMLElement>('[data-inline-action="retry"]');
  if (image.error && !retry) appendRetryButton(node, image);
  if (!image.error) retry?.remove();
}

function attachImageErrorHandler(image: HTMLImageElement) {
  image.addEventListener("error", () => {
    image.dataset.inlineImageError = "true";
    image.removeAttribute("src");
    image.classList.add("bg-muted");
  });
}

function setImageData(node: HTMLElement, image: RichTextImage) {
  if (image.assetId) node.dataset.assetId = image.assetId;
  else delete node.dataset.assetId;
  node.dataset.url = image.url;
  node.dataset.mimeType = image.mimeType;
  node.dataset.source = image.source;
  node.dataset.name = image.name ?? "Image";
  if (image.url) {
    node.dataset.inlinePreviewSrc = image.url;
    node.dataset.inlinePreviewLabel = image.name ?? "Image";
  }
}

function toRichTextImage(attachment: ImageAttachmentState): RichTextImage {
  return {
    id: attachment.id,
    ...(attachment.assetId ? { assetId: attachment.assetId } : {}),
    url: attachment.url ?? attachment.preview,
    mimeType: attachment.mimeType,
    source: attachment.source,
    ...(attachment.name ? { name: attachment.name } : {}),
    uploading: attachment.uploading,
    ...(attachment.error ? { error: attachment.error } : {}),
    managed: true,
  };
}

function createSkillIcon(): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "h-4 w-4 shrink-0");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linejoin", "round");
  for (const d of ["m12 3 8 5v8l-8 5-8-5V8l8-5Z", "m4 8 8 5 8-5", "M12 13v8"]) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

function appendBlocks(node: Node, blocks: ContentBlock[], mentions: MessageMention[]) {
  if (node.nodeType === Node.TEXT_NODE) {
    if (node.textContent) blocks.push({ type: "text", text: node.textContent });
    return;
  }
  if (!(node instanceof HTMLElement)) return;
  const inlineType = node.dataset.inlineNode;
  if (inlineType === "mention") {
    const mention = mentions.find(
      (item) => item.id === node.dataset.mentionId && item.mentionType === node.dataset.mentionType,
    );
    if (mention) blocks.push({ type: "mention", ...mention });
    return;
  }
  if (inlineType === "image") {
    const assetId = node.dataset.assetId;
    const url = node.dataset.url;
    const mimeType = node.dataset.mimeType;
    const source = node.dataset.source;
    if (assetId && url && mimeType && (source === "upload" || source === "canvas-ref")) {
      blocks.push({
        type: "image",
        assetId,
        url,
        mimeType,
        source,
        ...(node.dataset.name ? { name: node.dataset.name } : {}),
      });
    }
    return;
  }
  if (node.tagName === "BR") {
    blocks.push({ type: "text", text: "\n" });
    return;
  }
  const isBlock = node.tagName === "DIV" || node.tagName === "P";
  const previous = blocks.at(-1);
  if (isBlock && previous && !(previous.type === "text" && previous.text.endsWith("\n"))) {
    blocks.push({ type: "text", text: "\n" });
  }
  for (const child of Array.from(node.childNodes)) appendBlocks(child, blocks, mentions);
  const last = blocks.at(-1);
  if (isBlock && node.nextSibling && !(last?.type === "text" && last.text.endsWith("\n"))) {
    blocks.push({ type: "text", text: "\n" });
  }
}

function readPlainText(root: Node, inlineSeparator = ""): string {
  let text = "";
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent ?? "";
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.matches(INLINE_NODE_SELECTOR)) {
      text += inlineSeparator;
      return;
    }
    if (node.tagName === "BR") {
      text += "\n";
      return;
    }
    const isBlock = node.tagName === "DIV" || node.tagName === "P";
    if (isBlock && text && !text.endsWith("\n")) text += "\n";
    for (const child of Array.from(node.childNodes)) visit(child);
    if (isBlock && node.nextSibling && !text.endsWith("\n")) text += "\n";
  };
  for (const node of Array.from(root.childNodes)) visit(node);
  return text;
}

function triggerBeforeCaret(root: HTMLDivElement | null, caret: Range, trigger: "@" | "/") {
  if (!root || !caret.collapsed || !root.contains(caret.startContainer)) return null;
  const container = caret.startContainer instanceof HTMLElement
    ? caret.startContainer
    : caret.startContainer.parentElement;
  if (container?.closest(INLINE_NODE_SELECTOR)) return null;
  const prefix = document.createRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(caret.startContainer, caret.startOffset);
  const text = readPlainText(prefix.cloneContents(), "\ufffc");
  const match = text.match(new RegExp(`(?:^|[\\s\\ufffc])${trigger}([^\\s@/\\ufffc]*)$`));
  if (!match) return null;
  const query = match[1] ?? "";
  let remaining = query.length + 1;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!node.parentElement?.closest(INLINE_NODE_SELECTOR) && prefix.intersectsNode(node)) {
      nodes.push(node);
    }
  }
  for (const node of nodes.reverse()) {
    const length = node === caret.startContainer ? caret.startOffset : node.length;
    if (remaining <= length) {
      const range = caret.cloneRange();
      range.setStart(node, length - remaining);
      return { query, range };
    }
    remaining -= length;
  }
  return null;
}

function deleteTriggerBeforeCaret(root: HTMLDivElement | null, range: Range, trigger: "@" | "/"): boolean {
  const match = triggerBeforeCaret(root, range, trigger);
  if (!match) return false;
  range.setStart(match.range.startContainer, match.range.startOffset);
  range.deleteContents();
  range.collapse(true);
  return true;
}

function previousAtomicSibling(range: Range): HTMLElement | null {
  let node: Node | null = range.startContainer;
  if (node.nodeType === Node.TEXT_NODE && range.startOffset > 0) {
    const textBeforeCaret = node.textContent?.slice(0, range.startOffset) ?? "";
    if (textBeforeCaret.trim() !== "") return null;
    node = node.previousSibling;
  } else if (node.nodeType === Node.TEXT_NODE) node = node.previousSibling;
  else if (node.nodeType === Node.ELEMENT_NODE) node = node.childNodes[range.startOffset - 1] ?? null;
  while (
    node &&
    node.nodeType === Node.TEXT_NODE &&
    !(node.textContent ?? "").trim()
  ) {
    node = node.previousSibling;
  }
  return node instanceof HTMLElement && node.matches(INLINE_NODE_SELECTOR) ? node : null;
}

function trailingAtomicSibling(root: HTMLDivElement | null): HTMLElement | null {
  if (!root) return null;
  let node: Node | null = root.lastChild;
  while (node && node.nodeType === Node.TEXT_NODE && !(node.textContent ?? "").trim()) {
    node = node.previousSibling;
  }
  return node instanceof HTMLElement && node.matches(INLINE_NODE_SELECTOR) ? node : null;
}

function isRangeAtEnd(range: Range, root: HTMLDivElement | null): boolean {
  if (!root || !root.contains(range.endContainer)) return false;
  const end = document.createRange();
  end.selectNodeContents(root);
  end.collapse(false);
  return range.compareBoundaryPoints(Range.END_TO_END, end) === 0;
}

function findMentionNode(root: HTMLDivElement | null, id: string): HTMLElement | null {
  if (!root) return null;
  return Array.from(root.querySelectorAll<HTMLElement>('[data-inline-node="mention"]')).find(
    (node) => node.dataset.mentionId === id,
  ) ?? null;
}

function findImageNode(root: HTMLDivElement | null, id: string): HTMLElement | null {
  if (!root) return null;
  return Array.from(root.querySelectorAll<HTMLElement>('[data-inline-node="image"]')).find(
    (node) => node.dataset.inlineId === id,
  ) ?? null;
}

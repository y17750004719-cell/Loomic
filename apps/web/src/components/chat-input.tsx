"use client";

import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import type {
  ContextStatus,
  DraftMessage,
  MessageMention,
  SessionStats,
} from "@loomic/shared";
import type { ImageAttachmentState } from "../hooks/use-image-attachments";
import { useImageModelPreference } from "../hooks/use-image-model-preference";
import type { MessageQueueAPI } from "../hooks/use-message-queue";
import { useVideoModelPreference } from "../hooks/use-video-model-preference";
import { AgentModelSelector } from "./agent-model-selector";
import { ContextRing } from "./chat/context-ring";
import { ImageModelPreferencePopover } from "./image-model-preference";
import {
  type RichTextImage,
  RichTextInput,
  type RichTextInputHandle,
} from "./rich-text-input";
import { useToast } from "./toast";

type ChatInputProps = {
  contextStatus?: ContextStatus | undefined;
  sessionStats?: SessionStats | undefined;
  onSend: (message: string) => void;
  onStop?: (() => void) | undefined;
  disabled?: boolean;
  streaming?: boolean;
  messageQueue?: MessageQueueAPI;
  onQueued?: () => void;
  attachments?: ImageAttachmentState[];
  onAddFiles?: (files: File[]) => ImageAttachmentState[] | undefined;
  onRemoveAttachment?: (id: string) => void;
  onRetryAttachment?: (id: string) => void;
  isUploading?: boolean;
  onAtQuery?: (query: string | null) => void;
  onSlashQuery?: (query: string | null) => void;
};

export type ChatInputHandle = {
  restoreDraft: (draft: DraftMessage) => boolean;
  /** Insert a mention at cursor position */
  insertMention: (mention: MessageMention) => void;
  replaceTriggerWithMention: (
    mention: MessageMention,
    trigger: "@" | "/",
  ) => void;
  insertImage: (image: RichTextImage) => void;
  replaceTriggerWithImage: (image: RichTextImage, trigger: "@" | "/") => void;
  removeImage: (imageId: string) => void;
  /** Get all mentions from the rich text input */
  getMentions: () => MessageMention[];
  getInlineBlocks: () => import("@loomic/shared").ContentBlock[];
  /** Clear the entire input (text and mentions) */
  clearInput: () => void;
};

export const ChatInput = forwardRef<ChatInputHandle, ChatInputProps>(
  function ChatInput(
    {
      onSend,
      onStop,
      contextStatus,
      sessionStats,
      disabled,
      streaming = false,
      messageQueue,
      onQueued,
      attachments,
      onAddFiles,
      onRemoveAttachment,
      onRetryAttachment,
      isUploading,
      onAtQuery,
      onSlashQuery,
    },
    ref,
  ) {
    const [value, setValue] = useState("");
    const { toast } = useToast();
    const [inlineBlockCount, setInlineBlockCount] = useState(0);
    const richTextInputRef = useRef<RichTextInputHandle>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { preference } = useImageModelPreference(false, false);
    const { preference: videoPreference } = useVideoModelPreference(
      false,
      false,
    );
    const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
    const modelBtnRef = useRef<HTMLButtonElement>(null);

    useImperativeHandle(ref, () => ({
      restoreDraft(draft) {
        const editor = richTextInputRef.current;
        if (!editor) return false;
        if (editor.getInlineBlocks().length > 0 || attachments?.length) {
          toast(
            "Send or clear your current draft before editing a queued message",
          );
          return false;
        }
        editor.restoreDraft(
          draft.contentBlocks.length
            ? draft.contentBlocks
            : [{ type: "text", text: draft.text }],
        );
        return true;
      },
      insertMention(mention: MessageMention) {
        richTextInputRef.current?.insertMention(mention);
      },
      replaceTriggerWithMention(mention: MessageMention, trigger: "@" | "/") {
        richTextInputRef.current?.replaceTriggerWithMention(mention, trigger);
      },
      insertImage(image: RichTextImage) {
        richTextInputRef.current?.insertImage(image);
      },
      replaceTriggerWithImage(image: RichTextImage, trigger: "@" | "/") {
        richTextInputRef.current?.replaceTriggerWithImage(image, trigger);
      },
      removeImage(imageId: string) {
        richTextInputRef.current?.removeImage(imageId);
      },
      getMentions() {
        return richTextInputRef.current?.getMentions() || [];
      },
      getInlineBlocks() {
        return richTextInputRef.current?.getInlineBlocks() || [];
      },
      clearInput() {
        richTextInputRef.current?.clear();
      },
    }));

    const handleSubmit = useCallback(() => {
      const trimmed =
        richTextInputRef.current?.getValue().trim() ?? value.trim();
      const blocks = richTextInputRef.current?.getInlineBlocks() ?? [];
      const hasInlineContent = blocks.some(
        (block) => block.type !== "text" || block.text.trim(),
      );
      if ((!trimmed && !hasInlineContent) || disabled || isUploading) return;
      if (attachments?.some((attachment) => attachment.error)) {
        toast("Retry or remove failed uploads before sending", "error");
        return;
      }
      if (streaming || (messageQueue && !messageQueue.isEmpty)) {
        if (!messageQueue) return;
        const contentBlocks = blocks;
        try {
          messageQueue.enqueue({
            text: trimmed,
            contentBlocks,
            attachments: contentBlocks.flatMap((block) => {
              if (block.type !== "image") return [];
              const { type: _type, source, ...attachment } = block;
              return [
                {
                  ...attachment,
                  source: source === "generated" ? "canvas-ref" : source,
                },
              ];
            }),
            mentions: richTextInputRef.current?.getMentions() ?? [],
          });
        } catch (error) {
          toast(
            error instanceof Error ? error.message : "Unable to queue message",
            "error",
          );
          return;
        }
        onQueued?.();
        toast("Message queued", "success");
      } else {
        onSend(trimmed);
      }
      richTextInputRef.current?.clear();
    }, [
      value,
      disabled,
      isUploading,
      onSend,
      attachments,
      streaming,
      messageQueue,
      onQueued,
      toast,
    ]);

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        if (e.target !== e.currentTarget || e.nativeEvent.keyCode === 229)
          return;
        // Ignore Enter during IME composition (e.g. Chinese input confirming a candidate)
        if (
          (e.key === "Enter" || e.key === "Tab") &&
          !e.shiftKey &&
          !e.nativeEvent.isComposing &&
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey
        ) {
          // Empty Tab keeps normal keyboard focus navigation available.
          if (e.key === "Tab" && !value.trim() && inlineBlockCount === 0)
            return;
          e.preventDefault();
          handleSubmit();
        }
      },
      [handleSubmit, value, inlineBlockCount],
    );

    const insertAttachments = useCallback(
      (next: ImageAttachmentState[] | undefined) => {
        for (const attachment of next ?? []) {
          richTextInputRef.current?.insertImage({
            id: attachment.id,
            ...(attachment.assetId ? { assetId: attachment.assetId } : {}),
            url: attachment.url ?? attachment.preview,
            mimeType: attachment.mimeType,
            source: attachment.source,
            ...(attachment.name ? { name: attachment.name } : {}),
            uploading: attachment.uploading,
            ...(attachment.error ? { error: attachment.error } : {}),
            managed: true,
          });
        }
      },
      [],
    );

    const handleFileChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = e.target.files;
        if (files && files.length > 0 && onAddFiles) {
          insertAttachments(onAddFiles(Array.from(files)));
          // The file dialog restores focus after change handlers finish.
          queueMicrotask(() => richTextInputRef.current?.focus());
        }
        e.target.value = "";
      },
      [insertAttachments, onAddFiles],
    );

    const handleDrop = useCallback(
      (e: React.DragEvent) => {
        e.preventDefault();
        if (!onAddFiles) return;
        const files = Array.from(e.dataTransfer.files).filter((f) =>
          f.type.startsWith("image/"),
        );
        if (files.length > 0) {
          insertAttachments(onAddFiles(files));
        }
      },
      [insertAttachments, onAddFiles],
    );

    const handleDragOver = useCallback((e: React.DragEvent) => {
      e.preventDefault();
    }, []);

    const handlePaste = useCallback(
      (e: React.ClipboardEvent) => {
        if (!onAddFiles) return;
        const files = Array.from(e.clipboardData.items)
          .filter((item) => item.type.startsWith("image/"))
          .map((item) => item.getAsFile())
          .filter((file): file is File => file !== null);
        if (files.length > 0) {
          e.preventDefault();
          insertAttachments(onAddFiles(files));
        }
      },
      [insertAttachments, onAddFiles],
    );

    const hasContent =
      value.trim().length > 0 ||
      inlineBlockCount > 0 ||
      Boolean(
        attachments?.some(
          (attachment) =>
            attachment.assetId && attachment.url && !attachment.error,
        ),
      );

    return (
      <div className="px-2 pb-2">
        <div
          className="flex min-h-[120px] flex-col justify-between gap-2 rounded-xl border-[0.5px] border-border bg-card p-2 transition-[border] focus-within:border-border"
          onDrop={handleDrop}
          onDragOver={handleDragOver}
        >
          <RichTextInput
            ref={richTextInputRef}
            disabled={Boolean(disabled)}
            onChange={setValue}
            onAtQuery={onAtQuery}
            onSlashQuery={onSlashQuery}
            onInlineBlocksChange={(blocks) =>
              setInlineBlockCount(blocks.length)
            }
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            {...(attachments ? { attachments } : {})}
            {...(onRemoveAttachment ? { onRemoveAttachment } : {})}
            {...(onRetryAttachment ? { onRetryAttachment } : {})}
            placeholder='Start with an idea, or type "@" for resources, "/" for skills'
            className="min-h-[48px]"
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              {onAddFiles && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    multiple
                    className="hidden"
                    onChange={handleFileChange}
                  />
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-8 w-8 items-center justify-center rounded-full border-[0.5px] border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    title="Attach images"
                  >
                    <svg
                      aria-hidden="true"
                      className="h-[14px] w-[14px]"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path d="M16 1.1A4.9 4.9 0 0 1 20.9 6a4.9 4.9 0 0 1-1.429 3.457h.001l-8.414 8.587-.007.006a2.9 2.9 0 0 1-3.887.193l-.213-.192a2.9 2.9 0 0 1-.007-4.095l8.414-8.586a.9.9 0 0 1 1.286 1.26L8.23 15.216l-.007.006a1.1 1.1 0 0 0 1.556 1.555l8.407-8.579.007-.007a3.1 3.1 0 0 0 .105-4.271l-.105-.112a3.1 3.1 0 0 0-4.384 0L5.4 12.387l-.007.006a5.1 5.1 0 0 0 7.214 7.213l7.749-7.934a.9.9 0 0 1 1.288 1.256l-7.753 7.938q-.005.007-.012.014a6.9 6.9 0 0 1-9.758-9.76l8.408-8.578.007-.007A4.9 4.9 0 0 1 16 1.1" />
                    </svg>
                  </button>
                </>
              )}
              {/* Agent model selector */}
              <AgentModelSelector compact />
              {/* Model preference button */}
              <div className="relative">
                <button
                  ref={modelBtnRef}
                  type="button"
                  onClick={() => setModelPopoverOpen((prev) => !prev)}
                  title="设置偏好"
                  aria-label="设置偏好"
                  aria-haspopup="dialog"
                  aria-expanded={modelPopoverOpen}
                  className={`flex h-8 w-8 items-center justify-center rounded-full border-[0.5px] transition-colors ${
                    preference.mode === "manual" ||
                    videoPreference.mode === "manual"
                      ? "border-accent bg-accent/20 text-accent-foreground"
                      : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                  }`}
                >
                  <svg
                    aria-hidden="true"
                    className="h-[14px] w-[14px]"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                  >
                    <path d="M10.8 1.307a2.33 2.33 0 0 1 2.4 0l7.67 4.602A2.33 2.33 0 0 1 22 7.907v8.361a2.33 2.33 0 0 1-1.13 1.998l-7.67 4.602-.141.078a2.33 2.33 0 0 1-2.258-.078l-7.67-4.602A2.33 2.33 0 0 1 2 16.268V7.907a2.33 2.33 0 0 1 1.003-1.915l.128-.083z" />
                  </svg>
                </button>
                <ImageModelPreferencePopover
                  open={modelPopoverOpen}
                  onClose={() => setModelPopoverOpen(false)}
                  anchorRef={modelBtnRef}
                />
              </div>
            </div>
            <div className="flex items-center gap-1">
              <ContextRing status={contextStatus} stats={sessionStats} />
              {onStop && (
                <button
                  type="button"
                  onClick={onStop}
                  aria-label="Stop current task"
                  title="Stop current task"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/80 active:bg-primary/90"
                >
                  <span
                    aria-hidden="true"
                    className="size-2.5 rounded-sm bg-current"
                  />
                </button>
              )}
              {(!onStop || hasContent) && (
                <button
                  type="button"
                  onClick={handleSubmit}
                  aria-label={streaming ? "Queue message" : "Send message"}
                  disabled={disabled || !hasContent || isUploading}
                  className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/80 active:bg-primary/90 disabled:opacity-20 disabled:cursor-not-allowed"
                >
                  <svg
                    aria-hidden="true"
                    className="h-[14px] w-[14px]"
                    viewBox="0 0 14 14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                  >
                    <path d="M7 11.5V2.5" />
                    <path d="M3 6.5L7 2.5L11 6.5" />
                  </svg>
                </button>
              )}
            </div>
          </div>
        </div>
        <p className="px-1 pt-1 text-[11px] text-muted-foreground">
          Press <kbd>Enter</kbd> / <kbd>Tab</kbd> to{" "}
          {streaming || (messageQueue && !messageQueue.isEmpty)
            ? "queue"
            : "send"}
          {" · "}
          <kbd>Shift+Enter</kbd> for a new line
        </p>
      </div>
    );
  },
);

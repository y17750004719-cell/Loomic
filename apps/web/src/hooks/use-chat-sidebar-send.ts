import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { localMediaUrl } from "../lib/local-media-url";

import type {
  DraftMessage,
  ImageArtifact,
  ImageGenerationPreference,
  MessageMention,
  QueuedMessage,
  StreamEvent,
  VideoArtifact,
  VideoGenerationPreference,
} from "@loomic/shared";
import type { ChatInputHandle } from "../components/chat-input";
import { buildChatDraft } from "../lib/chat-message-draft";
import { clientLogger } from "../lib/client-logger";
import { runChatStream } from "../lib/run-chat-stream";
import { saveMessage } from "../lib/server-api";
import type { Message } from "./use-chat-sessions";
import type { ReadyAttachment } from "./use-image-attachments";
import type { MessageQueueAPI } from "./use-message-queue";
import type { WebSocketHandle } from "./use-websocket";

type MessageUpdater = (
  sessionId: string,
  updater: (messages: Message[]) => Message[],
) => void;

type StreamApplier = (
  event: StreamEvent,
  assistantId: string,
  sessionId: string,
) => void;

type SendFailure = {
  message: QueuedMessage;
  sessionId: string;
  persisted: boolean;
  queued: boolean;
};

export function useChatSidebarSend({
  messageQueue,
  beforeSend,
  accessTokenRef,
  activeImageGenerationPreferenceRef,
  activeSessionIdRef,
  activeVideoGenerationPreferenceRef,
  agentModelRef,
  applyStreamEvent,
  autoTitleSession,
  canvasId,
  chatInputRef,
  clearComposerAttachments,
  onCanvasSync,
  onImageGenerated,
  onStreamEvent,
  onVideoGenerated,
  setStreaming,
  showToast,
  streaming,
  updateSessionMessages,
  ws,
}: {
  messageQueue?: MessageQueueAPI;
  beforeSend?:
    | (() => Promise<void> | Promise<ReadonlyMap<string, string | null>>)
    | undefined;
  accessTokenRef: RefObject<string>;
  activeImageGenerationPreferenceRef: RefObject<
    ImageGenerationPreference | undefined
  >;
  activeSessionIdRef: RefObject<string | null>;
  activeVideoGenerationPreferenceRef: RefObject<
    VideoGenerationPreference | undefined
  >;
  agentModelRef: RefObject<string | null>;
  applyStreamEvent: StreamApplier;
  autoTitleSession: (text: string) => void;
  canvasId: string;
  chatInputRef: RefObject<ChatInputHandle | null>;
  clearComposerAttachments: () => void;
  onCanvasSync?: (() => void) | undefined;
  onImageGenerated?: ((artifact: ImageArtifact) => void) | undefined;
  onStreamEvent?: ((event: StreamEvent, sessionId: string) => void) | undefined;
  onVideoGenerated?: ((artifact: VideoArtifact) => void) | undefined;
  setStreaming: (streaming: boolean) => void;
  showToast: (message: string, variant: "error") => void;
  streaming: boolean;
  updateSessionMessages: MessageUpdater;
  ws: WebSocketHandle;
}) {
  const inFlight = useRef<AbortController | null>(null);
  const activeSessionId = activeSessionIdRef.current;
  const [failure, setFailure] = useState<SendFailure | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: canvas/session changes dispose the previous send, including pending saves.
  useEffect(() => {
    setFailure(null);
    return () => {
      const attempt = inFlight.current;
      inFlight.current = null;
      attempt?.abort();
    };
  }, [canvasId, activeSessionId]);

  const handleSend = useCallback(
    async (
      text: string,
      attachmentsOverride?: ReadyAttachment[],
      mediaPreferenceOverride?: {
        image?: ImageGenerationPreference | undefined;
        video?: VideoGenerationPreference | undefined;
      },
      mentionsOverride?: MessageMention[],
      queuedMessage?: QueuedMessage,
      retry?: SendFailure,
    ) => {
      const currentSessionId = retry?.sessionId ?? activeSessionIdRef.current;
      if (streaming || inFlight.current || !currentSessionId || !ws.connected)
        return;
      const attempt = new AbortController();
      inFlight.current = attempt;
      if (queuedMessage)
        messageQueue?.updateStatus(queuedMessage.id, "sending");

      const currentImageGenerationPreference = mediaPreferenceOverride
        ? mediaPreferenceOverride.image
        : activeImageGenerationPreferenceRef.current;
      const currentVideoGenerationPreference = mediaPreferenceOverride
        ? mediaPreferenceOverride.video
        : activeVideoGenerationPreferenceRef.current;
      const inlineBlocks =
        queuedMessage?.contentBlocks ??
        (attachmentsOverride !== undefined || mentionsOverride !== undefined
          ? [
              ...(text ? [{ type: "text" as const, text }] : []),
              ...(mentionsOverride ?? []).map((mention) => ({
                type: "mention" as const,
                ...mention,
              })),
            ]
          : (chatInputRef.current?.getInlineBlocks() ?? []));
      const draft = buildChatDraft(
        text,
        inlineBlocks,
        queuedMessage?.attachments ?? attachmentsOverride,
      );
      let message: QueuedMessage = queuedMessage ?? {
        ...draft,
        id: crypto.randomUUID(),
        queuedAt: new Date(),
        status: "pending",
      };
      const queued = retry?.queued ?? Boolean(queuedMessage);
      let persisted = retry?.persisted ?? false;
      if (beforeSend) {
        try {
          const replacements = await beforeSend();
          if (replacements?.size) {
            const updated = draft.contentBlocks.map((block) => {
              if (block.type !== "image" || block.source !== "canvas-ref")
                return block;
              const id = replacements.get(block.assetId);
              if (id === null)
                throw new Error(
                  "所附图层画板没有可见图层，请移除附件或显示图层。",
                );
              return id
                ? { ...block, assetId: id, url: localMediaUrl("", id) }
                : block;
            });
            message = { ...message, ...buildChatDraft(draft.text, updated) };
          }
          if (attempt.signal.aborted) return;
        } catch (error) {
          if (!attempt.signal.aborted) {
            if (queued) {
              setFailure({
                message,
                sessionId: currentSessionId,
                persisted,
                queued,
              });
              messageQueue?.updateStatus(message.id, "failed");
            }
            showToast(
              error instanceof Error ? error.message : "画布保存失败，请重试。",
              "error",
            );
          }
          return;
        } finally {
          if (inFlight.current === attempt) inFlight.current = null;
        }
        if (attempt.signal.aborted) return;
        inFlight.current = attempt;
      }
      const {
        text: promptText,
        contentBlocks,
        attachments: currentAttachments,
        mentions: currentMentions,
      } = message;
      const userMsg = {
        id: `user-${message.id}`,
        role: "user" as const,
        contentBlocks,
      };
      if (!queuedMessage) {
        clearComposerAttachments();
        chatInputRef.current?.clearInput();
      }
      updateSessionMessages(currentSessionId, (prev) =>
        prev.some((item) => item.id === userMsg.id) ? prev : [...prev, userMsg],
      );

      autoTitleSession(promptText);

      const assistantId = `assistant-${crypto.randomUUID()}`;
      updateSessionMessages(currentSessionId, (prev) => [
        ...prev,
        {
          id: assistantId,
          role: "assistant" as const,
          contentBlocks: [],
          startTime: Date.now(),
        },
      ]);
      setStreaming(true);

      let onAbort = () => {};
      try {
        // Save before starting a run so a persistence failure cannot silently lose a prompt.
        // shortcut: a lost save response can duplicate history on manual retry; add server idempotency when supported.
        if (!persisted) {
          const aborted = new Promise<never>((_resolve, reject) => {
            onAbort = () => reject(new Error("Chat changed during send"));
            attempt.signal.addEventListener("abort", onAbort, { once: true });
          });

          await Promise.race([
            saveMessage(accessTokenRef.current, currentSessionId, {
              role: "user",
              content: promptText,
              contentBlocks,
            }),
            aborted,
          ]);
          persisted = true;
        }
        const perf = {
          t0Send: performance.now(),
          gotFirstToken: false,
        };
        await runChatStream(
          ws,
          {
            sessionId: currentSessionId,
            conversationId: canvasId,
            prompt: promptText,
            canvasId,
            accessToken: accessTokenRef.current,
            ...(currentAttachments.length > 0
              ? { attachments: currentAttachments }
              : {}),
            ...(currentMentions.length > 0
              ? { mentions: currentMentions }
              : {}),
            ...(currentImageGenerationPreference
              ? {
                  imageGenerationPreference: currentImageGenerationPreference,
                }
              : {}),
            ...(currentVideoGenerationPreference
              ? {
                  videoGenerationPreference: currentVideoGenerationPreference,
                }
              : {}),
            ...(agentModelRef.current ? { model: agentModelRef.current } : {}),
          },
          (event) => {
            if (!perf.gotFirstToken && event.type === "message.delta") {
              perf.gotFirstToken = true;
              clientLogger.debug("chat_first_token", {
                elapsedMs: performance.now() - perf.t0Send,
              });
            }
            applyStreamEvent(event, assistantId, currentSessionId);
            onStreamEvent?.(event, currentSessionId);
            const backendInserted =
              event.type === "tool.completed" &&
              event.output &&
              typeof (event.output as Record<string, unknown>).elementId ===
                "string";
            if (
              event.type === "tool.completed" &&
              event.artifacts &&
              event.toolName !== "screenshot_canvas" &&
              !backendInserted
            ) {
              for (const artifact of event.artifacts) {
                if (artifact.type === "image") onImageGenerated?.(artifact);
                if (artifact.type === "video") onVideoGenerated?.(artifact);
              }
            }
            if (event.type === "canvas.sync") onCanvasSync?.();
            if (
              event.type === "run.failed" &&
              (agentModelRef.current ?? "").includes("preview")
            ) {
              showToast(
                "当前 Preview 模型请求不稳定，建议切换模型后重试",
                "error",
              );
            }
          },
          attempt.signal,
        );
        if (queuedMessage) messageQueue?.remove(queuedMessage.id);
      } catch (error) {
        if (attempt.signal.aborted) return;
        console.error("[chat] Send failed:", error);
        if (activeSessionIdRef.current === currentSessionId) {
          setFailure({
            message,
            sessionId: currentSessionId,
            persisted,
            queued,
          });
          if (queued) messageQueue?.updateStatus(message.id, "failed");
          showToast("Message failed. Queue paused.", "error");
        }
        updateSessionMessages(currentSessionId, (prev) =>
          prev.map((message) => {
            if (
              message.id !== assistantId ||
              message.contentBlocks.some((block) => block.type === "text")
            ) {
              return message;
            }
            return {
              ...message,
              contentBlocks: [
                ...message.contentBlocks,
                { type: "text" as const, text: "Failed to get response." },
              ],
            };
          }),
        );
      } finally {
        attempt.signal.removeEventListener("abort", onAbort);
        if (inFlight.current === attempt) {
          inFlight.current = null;
          setStreaming(false);
        }
      }
    },
    [
      messageQueue,
      beforeSend,
      accessTokenRef,
      activeImageGenerationPreferenceRef,
      activeSessionIdRef,
      activeVideoGenerationPreferenceRef,
      agentModelRef,
      applyStreamEvent,
      autoTitleSession,
      canvasId,
      chatInputRef,
      clearComposerAttachments,
      onCanvasSync,
      onImageGenerated,
      onStreamEvent,
      onVideoGenerated,
      setStreaming,
      showToast,
      streaming,
      updateSessionMessages,
      ws,
    ],
  );

  const retryQueue = useCallback(() => {
    if (
      !failure ||
      streaming ||
      inFlight.current ||
      !ws.connected ||
      activeSessionIdRef.current !== failure.sessionId
    )
      return;
    setFailure(null);
    void handleSend(
      failure.message.text,
      undefined,
      undefined,
      undefined,
      failure.message,
      failure,
    );
  }, [failure, streaming, ws.connected, activeSessionIdRef, handleSend]);

  const skipQueue = useCallback(() => {
    if (failure?.queued) messageQueue?.remove(failure.message.id);
    setFailure(null);
  }, [failure, messageQueue]);

  const clearQueue = useCallback(() => {
    messageQueue?.clear();
    setFailure(null);
  }, [messageQueue]);

  const pauseResumedQueue = useCallback(
    (draft: DraftMessage) => {
      const sessionId = activeSessionIdRef.current;
      if (!sessionId || inFlight.current) return;
      setFailure({
        message: {
          ...draft,
          id: crypto.randomUUID(),
          queuedAt: new Date(),
          status: "failed",
        },
        sessionId,
        persisted: true,
        queued: false,
      });
      showToast("Message failed. Queue paused.", "error");
    },
    [activeSessionIdRef, showToast],
  );
  const hasActiveSend = useCallback(() => Boolean(inFlight.current), []);

  useEffect(() => {
    if (
      failure?.queued &&
      !messageQueue?.queue.some((message) => message.id === failure.message.id)
    )
      setFailure(null);
    if (
      failure ||
      streaming ||
      inFlight.current ||
      !ws.connected ||
      !messageQueue
    )
      return;
    if (
      messageQueue.queue.some(
        (message) =>
          message.status === "failed" || message.status === "sending",
      )
    )
      return;
    const next = messageQueue.queue[0];
    if (next) void handleSend(next.text, undefined, undefined, undefined, next);
  }, [failure, streaming, ws.connected, messageQueue, handleSend]);

  return {
    handleSend,
    pauseResumedQueue,
    hasActiveSend,
    queueRecovery: {
      paused: Boolean(failure),
      retry: retryQueue,
      skip: skipQueue,
      clear: clearQueue,
    },
  };
}

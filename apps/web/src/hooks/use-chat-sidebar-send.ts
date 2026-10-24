import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type {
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
  onStreamEvent?: ((event: StreamEvent) => void) | undefined;
  onVideoGenerated?: ((artifact: VideoArtifact) => void) | undefined;
  setStreaming: (streaming: boolean) => void;
  showToast: (message: string, variant: "error") => void;
  streaming: boolean;
  updateSessionMessages: MessageUpdater;
  ws: WebSocketHandle;
}) {
  const inFlight = useRef(false);
  const [failure, setFailure] = useState<SendFailure | null>(null);
  const handleSend = useCallback(
    async (
      text: string,
      attachmentsOverride?: ReadyAttachment[],
      imageGenerationPreferenceOverride?: ImageGenerationPreference,
      mentionsOverride?: MessageMention[],
      queuedMessage?: QueuedMessage,
      retry?: SendFailure,
    ) => {
      const currentSessionId = retry?.sessionId ?? activeSessionIdRef.current;
      if (streaming || inFlight.current || !currentSessionId || !ws.connected)
        return;
      inFlight.current = true;
      if (queuedMessage)
        messageQueue?.updateStatus(queuedMessage.id, "sending");

      const currentImageGenerationPreference =
        imageGenerationPreferenceOverride ??
        activeImageGenerationPreferenceRef.current;
      const currentVideoGenerationPreference =
        activeVideoGenerationPreferenceRef.current;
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
      const {
        text: promptText,
        contentBlocks,
        attachments: currentAttachments,
        mentions: currentMentions,
      } = draft;
      const message: QueuedMessage = queuedMessage ?? {
        ...draft,
        id: crypto.randomUUID(),
        queuedAt: new Date(),
        status: "pending",
      };
      const queued = retry?.queued ?? Boolean(queuedMessage);
      let persisted = retry?.persisted ?? false;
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

      let cleanup = () => {};
      try {
        // Save before starting a run so a persistence failure cannot silently lose a prompt.
        // shortcut: a lost save response can duplicate history on manual retry; add server idempotency when supported.
        if (!persisted) {
          await saveMessage(accessTokenRef.current, currentSessionId, {
            role: "user",
            content: promptText,
            contentBlocks,
          });
          persisted = true;
        }
        const perf = {
          t0Send: performance.now(),
          tAck: 0,
          gotFirstToken: false,
        };
        let resolveStream: () => void = () => {};
        let terminalError: Error | undefined;
        const streamDone = new Promise<void>((resolve) => {
          resolveStream = resolve;
        });
        const runIdRef = { current: "" };
        cleanup = ws.onEvent((event) => {
          if (!runIdRef.current || event.runId !== runIdRef.current) return;
          if (!perf.gotFirstToken && event.type === "message.delta") {
            perf.gotFirstToken = true;
            clientLogger.debug("chat_first_token", {
              elapsedMs: performance.now() - perf.t0Send,
              ackToTokenMs: performance.now() - perf.tAck,
            });
          }
          applyStreamEvent(event, assistantId, currentSessionId);
          onStreamEvent?.(event);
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
          if (
            event.type === "run.completed" ||
            event.type === "run.failed" ||
            event.type === "run.canceled"
          ) {
            if (event.type !== "run.completed")
              terminalError = new Error(event.type);
            resolveStream();
          }
        });

        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => {
            cleanup();
            reject(new Error("WebSocket ack timeout — connection may be down"));
          }, 10_000);
          ws.startRun(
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
              ...(agentModelRef.current
                ? { model: agentModelRef.current }
                : {}),
            },
            (ack) => {
              clearTimeout(timeout);
              perf.tAck = performance.now();
              const runId = ack.payload.runId;
              if (typeof runId !== "string" || !runId) {
                reject(new Error("Run acknowledgement missing run ID"));
                return;
              }
              runIdRef.current = runId;
              resolve();
            },
          );
        });
        await streamDone;
        if (terminalError) throw terminalError;
        if (queuedMessage) messageQueue?.remove(queuedMessage.id);
      } catch (error) {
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
        cleanup();
        inFlight.current = false;
        setStreaming(false);
      }
    },
    [
      messageQueue,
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
    queueRecovery: {
      paused: Boolean(failure),
      retry: retryQueue,
      skip: skipQueue,
      clear: clearQueue,
    },
  };
}

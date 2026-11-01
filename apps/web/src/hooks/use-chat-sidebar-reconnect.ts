import { useEffect, useRef } from "react";

import type { ImageArtifact, StreamEvent, VideoArtifact } from "@loomic/shared";
import type { Message } from "./use-chat-sessions";
import type { WebSocketHandle } from "./use-websocket";

type MessageUpdater = (
  sessionId: string,
  updater: (messages: Message[]) => Message[],
) => void;

export function useChatSidebarReconnect({
  hasActiveSend,
  onRunFailed,
  activeSessionIdRef,
  applyStreamEvent,
  canvasId,
  initialPrompt,
  initialPromptSent,
  onCanvasSync,
  onImageGenerated,
  onStreamEvent,
  onVideoGenerated,
  reloadMessages,
  sessionsLoading,
  setStreaming,
  updateSessionMessages,
  ws,
}: {
  hasActiveSend?: () => boolean;
  onRunFailed?: () => void;
  activeSessionIdRef: React.RefObject<string | null>;
  applyStreamEvent: (
    event: StreamEvent,
    assistantId: string,
    sessionId: string,
  ) => void;
  canvasId: string;
  initialPrompt?: string | undefined;
  initialPromptSent: React.RefObject<boolean>;
  onCanvasSync: (() => void) | undefined;
  onImageGenerated: ((artifact: ImageArtifact) => void) | undefined;
  onStreamEvent: ((event: StreamEvent, sessionId: string) => void) | undefined;
  onVideoGenerated: ((artifact: VideoArtifact) => void) | undefined;
  reloadMessages: (sessionId: string) => Promise<void>;
  sessionsLoading: boolean;
  setStreaming: (streaming: boolean) => void;
  updateSessionMessages: MessageUpdater;
  ws: WebSocketHandle;
}) {
  const prevConnectedRef = useRef(false);
  const resumeUnsubscribe = useRef(() => {});
  const activeSessionId = activeSessionIdRef.current;
  // biome-ignore lint/correctness/useExhaustiveDependencies: resumed listeners belong to one canvas/session.
  useEffect(
    () => () => resumeUnsubscribe.current(),
    [canvasId, activeSessionId],
  );

  useEffect(() => {
    if (!ws.connected || sessionsLoading) {
      if (!ws.connected) {
        prevConnectedRef.current = false;
        resumeUnsubscribe.current();
      }
      return;
    }
    if (prevConnectedRef.current) return;
    prevConnectedRef.current = true;

    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return;
    if (initialPrompt && !initialPromptSent.current) return;

    void (async () => {
      await reloadMessages(sessionId);
      if (activeSessionIdRef.current !== sessionId) return;
      ws.resumeCanvas(canvasId, (ack) => {
        if (activeSessionIdRef.current !== sessionId) return;
        const activeRunId = (ack.payload as Record<string, unknown>)
          .activeRunId;
        if (!activeRunId || typeof activeRunId !== "string") return;
        if (hasActiveSend?.()) return;

        setStreaming(true);
        const assistantId = `resumed_${activeRunId}`;
        updateSessionMessages(sessionId, (prev) => {
          if (prev.some((message) => message.id === assistantId)) return prev;
          return [
            ...prev,
            { id: assistantId, role: "assistant", contentBlocks: [] },
          ];
        });

        const unsub = ws.onEvent((event) => {
          if (event.runId !== activeRunId) return;
          applyStreamEvent(event, assistantId, sessionId);
          onStreamEvent?.(event, sessionId);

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
            event.type === "run.completed" ||
            event.type === "run.failed" ||
            event.type === "run.canceled"
          ) {
            if (event.type !== "run.completed") onRunFailed?.();
            setStreaming(false);
            unsub();
            resumeUnsubscribe.current = () => {};
          }
        });
        resumeUnsubscribe.current = unsub;
      });
    })();
  }, [
    hasActiveSend,
    onRunFailed,
    activeSessionIdRef,
    applyStreamEvent,
    canvasId,
    initialPrompt,
    initialPromptSent,
    onCanvasSync,
    onImageGenerated,
    onStreamEvent,
    onVideoGenerated,
    reloadMessages,
    sessionsLoading,
    setStreaming,
    updateSessionMessages,
    ws,
  ]);
}

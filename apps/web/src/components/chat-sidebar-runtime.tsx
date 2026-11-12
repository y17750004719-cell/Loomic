"use client";

import { useCallback, useEffect, useRef } from "react";

import type {
  ImageArtifact,
  ImageGenerationPreference,
  StreamEvent,
  ToolBlock,
  VideoArtifact,
} from "@loomic/shared";
import {
  normalizeAgentModelValue,
  useAgentModel,
} from "../hooks/use-agent-model";
import { useBreakpoint } from "../hooks/use-breakpoint";
import { useChatSessions } from "../hooks/use-chat-sessions";
import { useChatSidebarReconnect } from "../hooks/use-chat-sidebar-reconnect";
import { useChatSidebarResources } from "../hooks/use-chat-sidebar-resources";
import { useChatSidebarSend } from "../hooks/use-chat-sidebar-send";
import { useChatStream } from "../hooks/use-chat-stream";
import {
  INITIAL_AGENT_MODEL_KEY,
  INITIAL_ATTACHMENTS_KEY,
  INITIAL_IMAGE_GENERATION_PREFERENCE_KEY,
} from "../hooks/use-create-project";
import type { ReadyAttachment } from "../hooks/use-image-attachments";
import { useImageModelPreference } from "../hooks/use-image-model-preference";
import { useJobFallbackPolling } from "../hooks/use-job-fallback-polling";
import { useMessageQueue } from "../hooks/use-message-queue";
import { useSessionStats } from "../hooks/use-session-stats";
import { useSidebarResize } from "../hooks/use-sidebar-resize";
import { useVideoModelPreference } from "../hooks/use-video-model-preference";
import type { WebSocketHandle } from "../hooks/use-websocket";
import type { CanvasSelectedElement } from "../lib/canvas-transform";
import { buildChatDraft } from "../lib/chat-message-draft";
import { formatJobError } from "../lib/format-job-error";
import type { CanvasImageItem } from "./canvas-image-picker";
import { ChatSidebarLayout } from "./chat-sidebar-layout";
import { ChatSidebarPanel } from "./chat-sidebar-panel";
import { useToast } from "./toast";

type ChatSidebarProps = {
  accessToken: string;
  canvasId: string;
  open: boolean;
  onToggle: () => void;
  onImageGenerated?: (artifact: ImageArtifact) => void | Promise<void>;
  onVideoGenerated?: (artifact: VideoArtifact) => void | Promise<void>;
  beforeSend?: () => Promise<void>;
  selectedCanvasImageIds?: string[];
  onCanvasSync?: () => void | Promise<void>;
  /** Called for every stream event. */
  onStreamEvent?: (event: StreamEvent) => void;
  initialPrompt?: string | undefined;
  initialSessionId?: string | undefined;
  onSessionChange?: (sessionId: string) => void;
  onRequestCanvasImages?: () => CanvasImageItem[];
  ws: WebSocketHandle;
  selectedCanvasElements?: CanvasSelectedElement[];
  onWidthChange?: (width: number) => void;
};

export function ChatSidebar({
  accessToken,
  canvasId,
  open,
  onToggle,
  onImageGenerated,
  onVideoGenerated,
  beforeSend,
  selectedCanvasImageIds,
  onCanvasSync,
  onStreamEvent,
  initialPrompt,
  initialSessionId,
  onSessionChange,
  onRequestCanvasImages,
  ws,
  selectedCanvasElements,
  onWidthChange,
}: ChatSidebarProps) {
  const breakpoint = useBreakpoint();

  // ── Session & message management (extracted hook with LRU cache) ──
  const {
    sessions,
    activeSessionId,
    activeSessionIdRef,
    messages,
    messagesRef,
    sessionsLoading,
    messagesLoading,
    streaming,
    setStreaming,
    updateSessionMessages,
    handleSelectSession,
    handleNewChat,
    handleDeleteSession,
    autoTitleSession,
    reloadMessages,
    accessTokenRef,
  } = useChatSessions({
    canvasId,
    accessToken,
    initialSessionId,
    onSessionChange,
  });
  const messageQueue = useMessageQueue(`${canvasId}:${activeSessionId ?? ""}`);
  const { stats: sessionStats, applyEvent: applyStatsEvent } = useSessionStats(
    activeSessionId,
    accessToken,
    ws.connected,
  );

  // ── Stream event handler (extracted hook, shared between send & reconnect) ──
  const { applyStreamEvent } = useChatStream(updateSessionMessages);

  const chatInputRef = useRef<import("./chat-input").ChatInputHandle>(null);

  const initialPromptSent = useRef(false);

  const resources = useChatSidebarResources({
    accessToken,
    selectedCanvasImageIds,
    onRequestCanvasImages,
    selectedCanvasElements,
    chatInputRef,
  });
  const {
    attachments: imageAttachments,
    addFiles,
    retryUpload,
    isUploading,
    atQuery,
    setAtQuery,
    slashQuery,
    setSlashQuery,
    mentionItems: mentionPickerItems,
    skillItems: skillCommandItems,
    handleRemoveAttachment,
    clearComposerAttachments,
    handleMentionSelect,
    handleSkillSelect,
    canvasImageItems,
  } = resources;

  const { activeImageGenerationPreference } = useImageModelPreference();
  const activeImageGenerationPreferenceRef = useRef(
    activeImageGenerationPreference,
  );
  activeImageGenerationPreferenceRef.current = activeImageGenerationPreference;

  const { activeVideoGenerationPreference } = useVideoModelPreference();
  const activeVideoGenerationPreferenceRef = useRef(
    activeVideoGenerationPreference,
  );
  activeVideoGenerationPreferenceRef.current = activeVideoGenerationPreference;

  const { model: agentModel } = useAgentModel();
  const agentModelRef = useRef(agentModel);
  agentModelRef.current = agentModel;

  const { toast: showToast } = useToast();
  const failureBurstRef = useRef({ count: 0, startedAt: 0 });

  const updateJobTool = useCallback(
    (
      sessionId: string,
      jobId: string,
      update: (block: ToolBlock) => ToolBlock,
    ) => {
      updateSessionMessages(sessionId, (prev) =>
        prev.map((message) => ({
          ...message,
          contentBlocks: message.contentBlocks.map((block) =>
            block.type === "tool" && block.output?.jobId === jobId
              ? update(block)
              : block,
          ),
        })),
      );
    },
    [updateSessionMessages],
  );

  const { checkForTimedOutJobs, startPolling } = useJobFallbackPolling({
    canvasId,
    accessTokenRef,
    onJobSucceeded: async (jobId, jobType, artifact, sessionId) => {
      // Await insertion so a download failure remains recoverable on the next poll.
      if (jobType === "image_generation" && artifact?.type === "image")
        await onImageGenerated?.(artifact);
      else if (jobType === "video_generation" && artifact?.type === "video")
        await onVideoGenerated?.(artifact);
      else await onCanvasSync?.();
      updateJobTool(sessionId, jobId, (block) => ({
        ...block,
        status: "completed",
        output: {
          ...block.output,
          error: undefined,
          success: true,
          jobStatus: "succeeded",
          jobPending: false,
        },
        outputSummary: artifact?.canvasInsertError ?? "生成完成",
        ...(artifact ? { artifacts: [artifact] } : {}),
      }));
    },
    onJobFailed: (job, sessionId) => {
      const error =
        job.status === "canceled"
          ? "生成任务已取消。"
          : formatJobError(job.error_code, job.error_message);
      updateJobTool(sessionId, job.id, (block) => ({
        ...block,
        status: "completed",
        output: {
          ...block.output,
          error,
          errorCode: job.error_code,
          success: false,
          jobStatus: job.status,
          jobPending: false,
        },
        outputSummary: `生成失败：${error}`,
      }));
      const burst = failureBurstRef.current;
      if (Date.now() - burst.startedAt >= 5000) {
        burst.count = 0;
        burst.startedAt = Date.now();
      }
      burst.count += 1;
      showToast(
        burst.count <= 3
          ? `生成失败：${error}`
          : `${burst.count} 个任务失败，请查看聊天消息。`,
        "error",
        {
          duration: 5000,
          ...(burst.count > 3 ? { id: `job-failures-${canvasId}` } : {}),
        },
      );
    },
    onJobProgress: (job, sessionId) => {
      const summary =
        job.status === "failed"
          ? job.job_type === "image_generation"
            ? "图片任务已结束，正在同步最终状态..."
            : `第 ${job.attempt_count}/${job.max_attempts} 次尝试失败，等待重试...`
          : job.attempt_count > 1
            ? job.job_type === "image_generation"
              ? "后台任务已恢复，正在继续同步结果..."
              : `正在重试 ${job.attempt_count}/${job.max_attempts}...`
            : job.download_completed_at
              ? "图片已下载，正在存储..."
              : job.generation_completed_at
                ? "供应商已出图，正在下载..."
                : "后台仍在生成，正在同步结果...";
      updateJobTool(sessionId, job.id, (block) => ({
        ...block,
        status: "completed",
        output: {
          ...block.output,
          error: undefined,
          success: undefined,
          jobStatus: job.status,
          jobPending: true,
        },
        outputSummary: summary,
      }));
    },
    onPollingStopped: (jobId, sessionId) => {
      updateJobTool(sessionId, jobId, (block) => ({
        ...block,
        status: "completed",
        output: {
          ...block.output,
          error: undefined,
          success: undefined,
          jobStatus: "unconfirmed",
          jobPending: false,
        },
        outputSummary: "暂未确认生成结果，同步已暂停，请刷新画布查看。",
      }));
    },
  });
  useEffect(() => {
    if (!activeSessionId) return;
    for (const message of messages) {
      for (const block of message.contentBlocks) {
        if (
          block.type === "tool" &&
          block.output?.jobPending === true &&
          typeof block.output.jobId === "string"
        ) {
          startPolling(
            block.output.jobId,
            typeof block.output.jobType === "string"
              ? block.output.jobType
              : "image_generation",
            activeSessionId,
          );
        }
      }
    }
  }, [activeSessionId, messages, startPolling]);
  const handleStreamEvent = useCallback(
    (event: StreamEvent, sessionId: string) => {
      checkForTimedOutJobs(event, sessionId);
      applyStatsEvent(event, sessionId);
      onStreamEvent?.(event);
    },
    [checkForTimedOutJobs, onStreamEvent, applyStatsEvent],
  );
  const handleImageGenerated = useCallback(
    async (artifact: ImageArtifact) => {
      try {
        await onImageGenerated?.(artifact);
      } catch (error) {
        console.error("[canvas] image insertion failed:", error);
        if (artifact.jobId && activeSessionId)
          startPolling(artifact.jobId, "image_generation", activeSessionId);
      }
    },
    [onImageGenerated, activeSessionId, startPolling],
  );

  const {
    sidebarWidth,
    sidebarMin: SIDEBAR_MIN,
    sidebarMax: SIDEBAR_MAX,
    handleMouseDown,
    handleTouchStart,
    handleResizeKeyDown,
  } = useSidebarResize(onWidthChange);

  const { handleSend, queueRecovery, pauseResumedQueue, hasActiveSend } =
    useChatSidebarSend({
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
      onImageGenerated: handleImageGenerated,
      onStreamEvent: handleStreamEvent,
      onVideoGenerated,
      setStreaming,
      showToast,
      streaming,
      updateSessionMessages,
      ws,
    });
  const handleResumedRunFailure = useCallback(() => {
    const message = [...messagesRef.current]
      .reverse()
      .find((item) => item.role === "user");
    if (message) pauseResumedQueue(buildChatDraft("", message.contentBlocks));
  }, [messagesRef, pauseResumedQueue]);

  // ── Auto-send initial prompt ──
  useEffect(() => {
    if (
      !initialPrompt ||
      sessionsLoading ||
      !ws.connected ||
      initialPromptSent.current
    )
      return;

    let storedAttachments: ReadyAttachment[] | undefined;
    let storedImageGenerationPreference: ImageGenerationPreference | undefined;
    let storedAgentModel: string | undefined;
    try {
      const raw = sessionStorage.getItem(INITIAL_ATTACHMENTS_KEY);
      if (raw) {
        storedAttachments = JSON.parse(raw) as ReadyAttachment[];
        sessionStorage.removeItem(INITIAL_ATTACHMENTS_KEY);
      }

      const preferenceRaw = sessionStorage.getItem(
        INITIAL_IMAGE_GENERATION_PREFERENCE_KEY,
      );
      if (preferenceRaw) {
        storedImageGenerationPreference = JSON.parse(
          preferenceRaw,
        ) as ImageGenerationPreference;
        sessionStorage.removeItem(INITIAL_IMAGE_GENERATION_PREFERENCE_KEY);
      }

      const modelRaw = sessionStorage.getItem(INITIAL_AGENT_MODEL_KEY);
      if (modelRaw) {
        storedAgentModel = modelRaw;
        sessionStorage.removeItem(INITIAL_AGENT_MODEL_KEY);
      }
    } catch {
      // Malformed JSON or unavailable storage
    }

    if (storedAgentModel) {
      agentModelRef.current = normalizeAgentModelValue(storedAgentModel);
    }

    const timer = setTimeout(() => {
      if (!activeSessionIdRef.current) return;
      initialPromptSent.current = true;
      void handleSend(
        initialPrompt,
        storedAttachments ?? [],
        storedImageGenerationPreference,
      );
    }, 0);

    return () => clearTimeout(timer);
  }, [
    initialPrompt,
    sessionsLoading,
    ws.connected,
    handleSend,
    activeSessionIdRef,
  ]);

  useChatSidebarReconnect({
    hasActiveSend,
    onRunFailed: handleResumedRunFailure,
    activeSessionIdRef,
    applyStreamEvent,
    canvasId,
    initialPrompt,
    initialPromptSent,
    onCanvasSync,
    onImageGenerated: handleImageGenerated,
    onStreamEvent: handleStreamEvent,
    onVideoGenerated,
    reloadMessages,
    sessionsLoading,
    setStreaming,
    updateSessionMessages,
    ws,
  });

  const panelContent = (
    <ChatSidebarPanel
      queueRecovery={queueRecovery}
      messageQueue={messageQueue}
      onQueued={clearComposerAttachments}
      accessToken={accessToken}
      sessionStats={sessionStats}
      sessions={sessions}
      activeSessionId={activeSessionId}
      messages={messages}
      sessionsLoading={sessionsLoading}
      messagesLoading={messagesLoading}
      streaming={streaming}
      connected={ws.connected}
      inputRef={chatInputRef}
      attachments={imageAttachments}
      isUploading={isUploading}
      mentionItems={mentionPickerItems}
      skillItems={skillCommandItems}
      atQuery={atQuery}
      slashQuery={slashQuery}
      onToggle={onToggle}
      onSelectSession={handleSelectSession}
      onNewChat={handleNewChat}
      onDeleteSession={handleDeleteSession}
      onSend={handleSend}
      onAddFiles={addFiles}
      onRemoveAttachment={handleRemoveAttachment}
      onRetryAttachment={retryUpload}
      onAtQuery={setAtQuery}
      onSlashQuery={setSlashQuery}
      onMentionSelect={handleMentionSelect}
      onSkillSelect={handleSkillSelect}
    />
  );

  return (
    <ChatSidebarLayout
      breakpoint={breakpoint}
      open={open}
      panelContent={panelContent}
      sidebarWidth={sidebarWidth}
      sidebarMin={SIDEBAR_MIN}
      sidebarMax={SIDEBAR_MAX}
      onToggle={onToggle}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
      onResizeKeyDown={handleResizeKeyDown}
    />
  );
}

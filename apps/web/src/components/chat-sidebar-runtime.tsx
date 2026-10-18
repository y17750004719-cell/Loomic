"use client";

import { useEffect, useRef, useState } from "react";

import type {
  ImageArtifact,
  ImageGenerationPreference,
  StreamEvent,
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
import { useSidebarResize } from "../hooks/use-sidebar-resize";
import { useVideoModelPreference } from "../hooks/use-video-model-preference";
import type { WebSocketHandle } from "../hooks/use-websocket";
import { claimDailyCredits } from "../lib/credits-api";
import type { CanvasSelectedElement } from "./canvas-editor";
import type { CanvasImageItem } from "./canvas-image-picker";
import { ChatSidebarLayout } from "./chat-sidebar-layout";
import { ChatSidebarPanel } from "./chat-sidebar-panel";
import { CreditInsufficientDialog } from "./credits/credit-insufficient-dialog";
import { useTierLimitToast } from "./credits/tier-limit-toast";
import { useToast } from "./toast";

type ChatSidebarProps = {
  accessToken: string;
  canvasId: string;
  open: boolean;
  onToggle: () => void;
  onImageGenerated?: (artifact: ImageArtifact) => void;
  onVideoGenerated?: (artifact: VideoArtifact) => void;
  onCanvasSync?: () => void;
  /** Called for every stream event — used by job fallback polling to detect timed-out jobs */
  onStreamEvent?: (event: StreamEvent) => void;
  initialPrompt?: string | undefined;
  initialSessionId?: string | undefined;
  onSessionChange?: (sessionId: string) => void;
  onRequestCanvasImages?: () => CanvasImageItem[];
  currentBrandKitId?: string | null;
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
  onCanvasSync,
  onStreamEvent,
  initialPrompt,
  initialSessionId,
  onSessionChange,
  onRequestCanvasImages,
  currentBrandKitId,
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

  // ── Stream event handler (extracted hook, shared between send & reconnect) ──
  const { applyStreamEvent } = useChatStream(updateSessionMessages);

  const [creditDialog, setCreditDialog] = useState<{
    open: boolean;
    currentBalance: number;
    requiredAmount: number;
    plan: string;
    dailyClaimed: boolean;
  } | null>(null);
  const chatInputRef = useRef<import("./chat-input").ChatInputHandle>(null);

  const initialPromptSent = useRef(false);

  const resources = useChatSidebarResources({
    accessToken,
    accessTokenRef,
    currentBrandKitId,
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

  const { showTierLimit } = useTierLimitToast();
  const { toast: showToast } = useToast();

  const {
    sidebarWidth,
    sidebarMin: SIDEBAR_MIN,
    sidebarMax: SIDEBAR_MAX,
    handleMouseDown,
    handleTouchStart,
    handleResizeKeyDown,
  } = useSidebarResize(onWidthChange);

  const handleSend = useChatSidebarSend({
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
    setCreditDialog,
    setStreaming,
    showTierLimit,
    showToast,
    streaming,
    updateSessionMessages,
    ws,
  });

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
  });

  const panelContent = (
    <ChatSidebarPanel
      accessToken={accessToken}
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

  const creditDialogEl = creditDialog && (
    <CreditInsufficientDialog
      open={creditDialog.open}
      onClose={() => setCreditDialog(null)}
      currentBalance={creditDialog.currentBalance}
      requiredAmount={creditDialog.requiredAmount}
      plan={creditDialog.plan}
      dailyClaimed={creditDialog.dailyClaimed}
      onClaimDaily={async () => {
        await claimDailyCredits(accessTokenRef.current);
      }}
    />
  );

  return (
    <ChatSidebarLayout
      breakpoint={breakpoint}
      open={open}
      panelContent={panelContent}
      creditDialog={creditDialogEl}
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

"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";

import type {
  ContentBlock,
  ImageArtifact,
  ImageGenerationPreference,
  MessageMention,
  StreamEvent,
  VideoArtifact,
  VideoGenerationPreference,
} from "@loomic/shared";
import {
  normalizeAgentModelValue,
  useAgentModel,
} from "../hooks/use-agent-model";
import { useBreakpoint } from "../hooks/use-breakpoint";
import { mapServerMessages, useChatSessions } from "../hooks/use-chat-sessions";
import { useChatStream } from "../hooks/use-chat-stream";
import {
  INITIAL_AGENT_MODEL_KEY,
  INITIAL_ATTACHMENTS_KEY,
  INITIAL_IMAGE_GENERATION_PREFERENCE_KEY,
} from "../hooks/use-create-project";
import type { ReadyAttachment } from "../hooks/use-image-attachments";
import { useImageAttachments } from "../hooks/use-image-attachments";
import { useImageModelPreference } from "../hooks/use-image-model-preference";
import { useVideoModelPreference } from "../hooks/use-video-model-preference";
import type { WebSocketHandle } from "../hooks/use-websocket";
import { fetchBrandKit } from "../lib/brand-kit-api";
import { claimDailyCredits } from "../lib/credits-api";
import {
  fetchWorkspaceSkills,
  saveMessage,
} from "../lib/server-api";
import type { CanvasSelectedElement } from "./canvas-editor";
import {
  type BrandKitMentionItem,
  type CanvasImageItem,
  MessageMentionPicker,
  type MessageMentionPickerItem,
  type SkillMentionItem,
} from "./canvas-image-picker";
import { ChatInput } from "./chat-input";
import { ChatMessage } from "./chat-message";
import { ChatSkills } from "./chat-skills";
import { CreditInsufficientDialog } from "./credits/credit-insufficient-dialog";
import { useTierLimitToast } from "./credits/tier-limit-toast";
import { ErrorBoundary } from "./error-boundary";
import { SessionSelector } from "./session-selector";
import { useToast } from "./toast";
import { SkillCommandPicker, type SkillCommandItem } from "./skill-command-picker";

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

function mentionToBlock(mention: MessageMention): Extract<ContentBlock, { type: "mention" }> {
  return { type: "mention", ...mention } as Extract<ContentBlock, { type: "mention" }>;
}

function blockToMention(block: Extract<ContentBlock, { type: "mention" }>): MessageMention {
  const { type: _type, ...mention } = block;
  return mention as MessageMention;
}

// ── Animation variants for sidebar slide in/out ──
const sidebarVariants = {
  closed: {
    opacity: 0,
    transition: {
      opacity: {
        duration: 0.15,
        ease: [0.4, 0, 1, 1] as const, // ease-in
      },
    },
  },
  open: () => ({
    opacity: 1,
    transition: {
      width: {
        duration: 0.3,
        ease: [0.4, 0, 0.2, 1] as const, // easeInOut
      },
      opacity: {
        duration: 0.2,
        ease: [0, 0, 0.2, 1] as const, // ease-out
      },
    },
  }),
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
  const isOverlay = breakpoint !== "desktop";

  // ── Session & message management (extracted hook with LRU cache) ──
  const {
    sessions,
    activeSessionId,
    activeSessionIdRef,
    messages,
    messagesRef,
    setMessages,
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

  // ── Mention & attachment state ──
  const [atQuery, setAtQuery] = useState<string | null>(null);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [brandKitMentionItems, setBrandKitMentionItems] = useState<
    BrandKitMentionItem[]
  >([]);
  const [skillMentionItems, setSkillMentionItems] = useState<
    SkillMentionItem[]
  >([]);
  const [creditDialog, setCreditDialog] = useState<{
    open: boolean;
    currentBalance: number;
    requiredAmount: number;
    plan: string;
    dailyClaimed: boolean;
  } | null>(null);
  const chatInputRef = useRef<import("./chat-input").ChatInputHandle>(null);

  const initialPromptSent = useRef(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef(false);
  const canvasSelectionRef = useRef(new Set<string>());
  const automaticCanvasRefsRef = useRef(new Map<string, string>());
  const suppressedCanvasRefsRef = useRef(new Set<string>());
  const prevConnectedRef = useRef(false);

  const {
    attachments: imageAttachments,
    addFiles,
    addCanvasRef,
    retryUpload,
    removeAttachment,
    clearAll: clearAttachments,
    isUploading,
  } = useImageAttachments(accessToken);

  const canvasImageItems = onRequestCanvasImages?.() ?? [];

  useEffect(() => {
    const selectedIds = new Set(
      (selectedCanvasElements ?? [])
        .filter((element) => element.type === "image" && element.fileId)
        .map((element) => element.id),
    );
    for (const assetId of canvasSelectionRef.current) {
      if (selectedIds.has(assetId)) continue;
      suppressedCanvasRefsRef.current.delete(assetId);
      const attachmentId = automaticCanvasRefsRef.current.get(assetId);
      if (attachmentId) removeAttachment(attachmentId);
      automaticCanvasRefsRef.current.delete(assetId);
    }
    canvasSelectionRef.current = selectedIds;

    // A node can be removed directly by the editor (Backspace, selection delete,
    // or a DOM input event) before the attachment callback reaches this effect.
    // Treat the missing automatic attachment as suppressed while its canvas item
    // remains selected so the next candidate refresh cannot resurrect it.
    for (const [assetId, attachmentId] of automaticCanvasRefsRef.current) {
      if (selectedIds.has(assetId) && !imageAttachments.some((attachment) => attachment.id === attachmentId)) {
        suppressedCanvasRefsRef.current.add(assetId);
        automaticCanvasRefsRef.current.delete(assetId);
      }
    }

    for (const item of canvasImageItems) {
      if (!selectedIds.has(item.assetId) || suppressedCanvasRefsRef.current.has(item.assetId)) continue;
      const existing = imageAttachments.find(
        (attachment) => attachment.source === "canvas-ref" && attachment.assetId === item.assetId,
      );
      const id = addCanvasRef({ assetId: item.assetId, url: item.url, mimeType: item.mimeType, name: item.name });
      if (!existing) automaticCanvasRefsRef.current.set(item.assetId, id);
    }
  }, [selectedCanvasElements, canvasImageItems, imageAttachments, addCanvasRef, removeAttachment]);

  const handleRemoveAttachment = useCallback((id: string) => {
    const attachment = imageAttachments.find((item) => item.id === id);
    if (attachment?.source === "canvas-ref" && attachment.assetId) {
      automaticCanvasRefsRef.current.delete(attachment.assetId);
      if (canvasSelectionRef.current.has(attachment.assetId)) {
        suppressedCanvasRefsRef.current.add(attachment.assetId);
      }
    }
    removeAttachment(id);
  }, [imageAttachments, removeAttachment]);

  const clearComposerAttachments = useCallback(() => {
    for (const assetId of canvasSelectionRef.current) suppressedCanvasRefsRef.current.add(assetId);
    automaticCanvasRefsRef.current.clear();
    clearAttachments();
  }, [clearAttachments]);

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

  // ── Sidebar resize ──
  const SIDEBAR_MIN = 300;
  const SIDEBAR_MAX = 600;
  const SIDEBAR_KEYBOARD_STEP = 20;
  const [sidebarWidth, setSidebarWidth] = useState(400);
  const isResizing = useRef(false);

  // Notify parent when sidebar width changes
  useEffect(() => {
    console.log('ChatSidebar: calling onWidthChange with', sidebarWidth);
    onWidthChange?.(sidebarWidth);
  }, [sidebarWidth, onWidthChange]);

  const clampWidth = useCallback(
    (w: number) => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)),
    [],
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      isResizing.current = true;
      const startX = e.clientX;
      const startWidth = sidebarWidth;

      const handleMouseMove = (moveEvent: MouseEvent) => {
        if (!isResizing.current) return;
        const delta = startX - moveEvent.clientX;
        setSidebarWidth(clampWidth(startWidth + delta));
      };

      const handleMouseUp = () => {
        isResizing.current = false;
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);
      };

      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
    },
    [sidebarWidth, clampWidth],
  );

  // Touch support for resize handle (mobile / tablet)
  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      isResizing.current = true;
      const startX = touch.clientX;
      const startWidth = sidebarWidth;

      const handleTouchMove = (moveEvent: TouchEvent) => {
        if (!isResizing.current) return;
        const t = moveEvent.touches[0];
        if (!t) return;
        moveEvent.preventDefault(); // prevent scroll during resize
        const delta = startX - t.clientX;
        setSidebarWidth(clampWidth(startWidth + delta));
      };

      const handleTouchEnd = () => {
        isResizing.current = false;
        document.removeEventListener("touchmove", handleTouchMove);
        document.removeEventListener("touchend", handleTouchEnd);
        document.removeEventListener("touchcancel", handleTouchEnd);
      };

      document.addEventListener("touchmove", handleTouchMove, {
        passive: false,
      });
      document.addEventListener("touchend", handleTouchEnd);
      document.addEventListener("touchcancel", handleTouchEnd);
    },
    [sidebarWidth, clampWidth],
  );

  // Keyboard support for resize handle (ArrowLeft/ArrowRight)
  const handleResizeKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setSidebarWidth((prev) => clampWidth(prev + SIDEBAR_KEYBOARD_STEP));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setSidebarWidth((prev) => clampWidth(prev - SIDEBAR_KEYBOARD_STEP));
      }
    },
    [clampWidth],
  );

  // ── Auto-scroll to bottom ──
  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const latestMessage = messages[messages.length - 1];

  useEffect(() => {
    if (latestMessage) scrollToBottom();
  }, [latestMessage, scrollToBottom]);

  // Fetch enabled workspace skills for / command
  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;

    fetchWorkspaceSkills(accessToken)
      .then((data) => {
        if (cancelled) return;
        const allSkills = data.skills ?? [];
        const enabledSkills = allSkills.filter((s) => s.enabled);
        console.log(
          `[chat-sidebar] Workspace skills loaded: ${allSkills.length} total, ${enabledSkills.length} enabled`,
        );
        setSkillMentionItems(
          enabledSkills.map((s) => ({
            kind: "skill" as const,
            id: s.id,
            label: s.name,
            slug: s.slug,
            description: s.description,
          })),
        );
      })
      .catch((err) => {
        console.error("[chat-sidebar] Failed to load workspace skills:", err);
        if (!cancelled) setSkillMentionItems([]);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  // ── Fetch brand kit items for @mention picker ──
  useEffect(() => {
    if (!currentBrandKitId) {
      setBrandKitMentionItems([]);
      return;
    }

    let cancelled = false;
    fetchBrandKit(accessTokenRef.current, currentBrandKitId)
      .then((kit) => {
        if (cancelled) return;
        setBrandKitMentionItems(
          kit.assets.map((asset) => ({
            kind: "brand-kit-asset" as const,
            id: asset.id,
            label: asset.display_name,
            assetType: asset.asset_type,
            ...(asset.text_content !== null
              ? { textContent: asset.text_content }
              : {}),
            ...(asset.file_url !== null ? { fileUrl: asset.file_url } : {}),
            thumbnailUrl:
              asset.asset_type === "logo" || asset.asset_type === "image"
                ? asset.file_url
                : null,
          })),
        );
      })
      .catch(() => {
        if (!cancelled) setBrandKitMentionItems([]);
      });

    return () => {
      cancelled = true;
    };
  }, [currentBrandKitId, accessTokenRef]);

  // ── Send message ──
  const handleSend = useCallback(
    async (
      text: string,
      attachmentsOverride?: ReadyAttachment[],
      imageGenerationPreferenceOverride?: ImageGenerationPreference,
      mentionsOverride?: MessageMention[],
    ) => {
      const currentSessionId = activeSessionIdRef.current;
      if (streaming || !currentSessionId) return;

      const currentImageGenerationPreference =
        imageGenerationPreferenceOverride ??
        activeImageGenerationPreferenceRef.current;
      const currentVideoGenerationPreference =
        activeVideoGenerationPreferenceRef.current;

      const inlineBlocks = attachmentsOverride !== undefined || mentionsOverride !== undefined
        ? [
            ...(text ? [{ type: "text" as const, text }] : []),
            ...(mentionsOverride ?? []).map((mention) => mentionToBlock(mention)),
          ]
        : (chatInputRef.current?.getInlineBlocks() ?? []);
      const inlineImageIds = new Set(
        inlineBlocks.flatMap((block) =>
          block.type === "image" ? [block.assetId] : [],
        ),
      );
      const contentBlocks: ContentBlock[] = [
        ...(inlineBlocks.length > 0 ? inlineBlocks : text ? [{ type: "text" as const, text }] : []),
      ];
      for (const attachment of attachmentsOverride ?? []) {
        if (inlineImageIds.has(attachment.assetId)) continue;
        inlineImageIds.add(attachment.assetId);
        contentBlocks.push({ type: "image", ...attachment });
      }
      const attachmentIds = new Set<string>();
      const currentAttachments: ReadyAttachment[] = contentBlocks.flatMap((block) => {
        if (block.type !== "image" || attachmentIds.has(block.assetId)) return [];
        attachmentIds.add(block.assetId);
        const { type: _type, name, ...attachment } = block;
        return [{ ...attachment, ...(name ? { name } : {}) }];
      });
      const currentMentions = contentBlocks.flatMap((block) =>
        block.type === "mention" ? [blockToMention(block)] : [],
      );
      const promptText = contentBlocks
        .filter((block): block is Extract<ContentBlock, { type: "text" }> => block.type === "text")
        .map((block) => block.text)
        .join("")
        .trim();
      const userMsg = {
        id: `user-${Date.now()}`,
        role: "user" as const,
        contentBlocks,
      };
      clearComposerAttachments();
      chatInputRef.current?.clearInput();
      updateSessionMessages(currentSessionId, (prev) => [...prev, userMsg]);

      // Persist user message (fire-and-forget)
      saveMessage(accessTokenRef.current, currentSessionId, {
        role: "user",
        content: promptText,
        contentBlocks,
      }).catch((err) =>
        console.error("[chat] Failed to save user message:", err),
      );

      // Auto-title from first user message
      autoTitleSession(promptText);

      // Create assistant placeholder with initial startTime
      const assistantId = `assistant-${Date.now()}`;
      const initialStartTime = Date.now();
      updateSessionMessages(currentSessionId, (prev) => [
        ...prev,
        {
          id: assistantId,
          role: "assistant" as const,
          contentBlocks: [],
          startTime: initialStartTime,
        },
      ]);
      setStreaming(true);
      abortRef.current = false;

      try {
        const perf = {
          t0Send: performance.now(),
          tAck: 0,
          tFirstToken: 0,
          gotFirstToken: false,
        };

        let resolveStream: () => void;
        const streamDone = new Promise<void>((r) => {
          resolveStream = r;
        });
        const runIdRef = { current: "" };

        const cleanup = ws.onEvent((event) => {
          if (!runIdRef.current || event.runId !== runIdRef.current) return;
          if (abortRef.current) {
            resolveStream();
            return;
          }

          // Track first token timing
          if (!perf.gotFirstToken && event.type === "message.delta") {
            perf.tFirstToken = performance.now();
            perf.gotFirstToken = true;
            console.log(
              `[perf] send → first token: ${(perf.tFirstToken - perf.t0Send).toFixed(0)}ms` +
                ` (ack→token: ${(perf.tFirstToken - perf.tAck).toFixed(0)}ms)`,
            );
          }

          // Billing error: route to appropriate UI, run.canceled will follow
          if (event.type === "billing.error") {
            if (event.code === "insufficient_credits") {
              setCreditDialog({
                open: true,
                currentBalance: event.currentBalance ?? 0,
                requiredAmount: event.requiredAmount ?? 0,
                plan: event.plan ?? "free",
                dailyClaimed: event.dailyClaimed ?? false,
              });
            } else {
              // model_not_accessible, resolution_not_allowed, concurrency_limit
              showTierLimit({ code: event.code, message: event.message });
            }
          }

          // Apply event to messages (single source of truth — shared with reconnect)
          applyStreamEvent(event, assistantId, currentSessionId);

          // Forward event to parent for fallback job polling (timed-out generation recovery)
          onStreamEvent?.(event);

          // Fire canvas insertion callbacks for image/video artifacts.
          // Skip if the backend already inserted the element (elementId in output).
          const backendInserted =
            event.type === "tool.completed" &&
            event.output &&
            typeof (event.output as Record<string, unknown>).elementId ===
              "string";
          if (
            event.type === "tool.completed" &&
            event.artifacts &&
            // Legacy replay guard: old screenshot events were stored as image artifacts.
            event.toolName !== "screenshot_canvas" &&
            !backendInserted
          ) {
            for (const artifact of event.artifacts) {
              if (artifact.type === "image" && onImageGenerated) {
                onImageGenerated(artifact as ImageArtifact);
              }
              if (artifact.type === "video" && onVideoGenerated) {
                onVideoGenerated(artifact as VideoArtifact);
              }
            }
          }

          if (event.type === "canvas.sync" && onCanvasSync) {
            onCanvasSync();
          }

          // Preview model hint: suggest switching when run fails
          if (event.type === "run.failed") {
            const currentModel = agentModelRef.current ?? "";
            if (currentModel.includes("preview")) {
              showToast(
                "当前 Preview 模型请求不稳定，建议切换模型后重试",
                "error",
              );
            }
          }

          if (
            event.type === "run.completed" ||
            event.type === "run.failed" ||
            event.type === "run.canceled"
          ) {
            resolveStream();
          }
        });

        // Start run via WebSocket
        const runId = await new Promise<string>((resolve, reject) => {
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
              // 🔍 DEBUG: 前端发送的模型偏好
              ...(() => {
                console.log('[DEBUG] 前端发送模型偏好:', currentImageGenerationPreference);
                return {};
              })(),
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
              console.log(
                `[perf] send → ack: ${(perf.tAck - perf.t0Send).toFixed(0)}ms`,
              );
              const id = ack.payload.runId as string;
              runIdRef.current = id;
              resolve(id);
            },
          );
        });
        await streamDone;
        cleanup();
      } catch {
        updateSessionMessages(currentSessionId, (prev) =>
          prev.map((m) => {
            if (m.id !== assistantId) return m;
            const hasText = m.contentBlocks.some((b) => b.type === "text");
            if (hasText) return m;
            return {
              ...m,
              contentBlocks: [
                ...m.contentBlocks,
                { type: "text" as const, text: "Failed to get response." },
              ],
            };
          }),
        );
      } finally {
        setStreaming(false);
      }
    },
    [
      streaming,
      canvasId,
      applyStreamEvent,
      updateSessionMessages,
      onImageGenerated,
      onVideoGenerated,
      onCanvasSync,
      onStreamEvent,
      clearComposerAttachments,
      ws,
      autoTitleSession,
      accessTokenRef,
      activeSessionIdRef,
      setStreaming,
      showTierLimit,
      showToast,
    ],
  );

  // ── Mention picker (只保留 Canvas Images 和 Brand Kit，移除 Skills) ──
  const mentionPickerItems: MessageMentionPickerItem[] = [
    ...canvasImageItems,
    ...brandKitMentionItems,
  ];

  // ── Skill command items (从 skillMentionItems 转换) ──
  const skillCommandItems: SkillCommandItem[] = skillMentionItems.map((item) => ({
    id: item.id,
    label: item.label,
    slug: item.slug,
    description: item.description || "", // 确保 description 不是 undefined
    category: "Custom", // TODO: 从 API 获取实际 category
  }));

  const handleMentionSelect = useCallback(
    (item: MessageMentionPickerItem) => {
      if (item.kind === "canvas-image") {
        automaticCanvasRefsRef.current.delete(item.assetId);
        suppressedCanvasRefsRef.current.delete(item.assetId);
        const id = addCanvasRef({
          assetId: item.assetId,
          url: item.url,
          mimeType: item.mimeType,
          name: item.name,
        });
        chatInputRef.current?.replaceTriggerWithImage({
          id,
          assetId: item.assetId,
          url: item.url,
          mimeType: item.mimeType,
          source: "canvas-ref",
          name: item.name,
          managed: true,
        }, "@");
        setAtQuery(null);
        return;
      }

      // Brand Kit Asset: 插入到富文本输入框
      if (item.kind === "brand-kit-asset") {
        const nextMention: MessageMention = {
          mentionType: "brand-kit-asset",
          id: item.id,
          label: item.label,
          assetType: item.assetType,
          ...(item.textContent !== undefined
            ? { textContent: item.textContent }
            : {}),
          ...(item.fileUrl !== undefined ? { fileUrl: item.fileUrl } : {}),
        };

        chatInputRef.current?.replaceTriggerWithMention(nextMention, "@");
      }

      setAtQuery(null);
    },
    [addCanvasRef],
  );

  const handleSkillSelect = useCallback((skill: SkillCommandItem) => {
    const nextMention: MessageMention = {
      mentionType: "skill",
      id: skill.id,
      label: skill.label,
      slug: skill.slug,
    };

    chatInputRef.current?.replaceTriggerWithMention(nextMention, "/");
    setSlashQuery(null);
  }, []);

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

  // ── Reconnection: resume canvas binding + reload messages ──
  // Uses the shared applyStreamEvent to handle live events — no duplicated logic.
  useEffect(() => {
    if (!ws.connected || sessionsLoading) {
      if (!ws.connected) prevConnectedRef.current = false;
      return;
    }
    if (prevConnectedRef.current) return;
    prevConnectedRef.current = true;

    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return;

    // Skip if initialPrompt effect will handle binding
    if (initialPrompt && !initialPromptSent.current) return;

    void (async () => {
      // Reload messages from DB (server may have persisted while disconnected)
      await reloadMessages(sessionId);

      // Resume canvas binding (after DB messages are set)
      ws.resumeCanvas(canvasId, (ack) => {
        const activeRunId = (ack.payload as Record<string, unknown>)
          .activeRunId;
        if (activeRunId && typeof activeRunId === "string") {
          setStreaming(true);

          const assistantId = `resumed_${activeRunId}`;
          // Must use updateSessionMessages (not setMessages) so the placeholder
          // lands in msgCacheRef as well as React state. applyStreamEvent reads
          // from the cache — if the placeholder only lives in React state, stream
          // events can't find it and the first updateSessionMessages call
          // overwrites state back to the stale cache (losing the placeholder).
          updateSessionMessages(sessionId, (prev) => {
            if (prev.some((m) => m.id === assistantId)) return prev;
            return [
              ...prev,
              {
                id: assistantId,
                role: "assistant" as const,
                contentBlocks: [],
              },
            ];
          });

          // Reuse the shared stream event handler — eliminates ~70 lines of duplication
          const unsub = ws.onEvent((evt) => {
            if (evt.runId !== activeRunId) return;

            applyStreamEvent(evt, assistantId, sessionId);
            onStreamEvent?.(evt);

            // Fire canvas insertion callbacks for artifacts arriving after reconnect.
            // Skip if the backend already inserted the element (elementId in output).
            const wsBackendInserted =
              evt.type === "tool.completed" &&
              evt.output &&
              typeof (evt.output as Record<string, unknown>).elementId ===
                "string";
            if (
              evt.type === "tool.completed" &&
              evt.artifacts &&
              // Legacy replay guard: old screenshot events were stored as image artifacts.
              evt.toolName !== "screenshot_canvas" &&
              !wsBackendInserted
            ) {
              for (const artifact of evt.artifacts) {
                if (artifact.type === "image" && onImageGenerated) {
                  onImageGenerated(artifact as ImageArtifact);
                }
                if (artifact.type === "video" && onVideoGenerated) {
                  onVideoGenerated(artifact as VideoArtifact);
                }
              }
            }

            if (evt.type === "canvas.sync" && onCanvasSync) {
              onCanvasSync();
            }

            if (
              evt.type === "run.completed" ||
              evt.type === "run.failed" ||
              evt.type === "run.canceled"
            ) {
              setStreaming(false);
              unsub();
            }
          });
        }
      });
    })();
  }, [
    ws.connected,
    ws,
    canvasId,
    sessionsLoading,
    applyStreamEvent,
    onStreamEvent,
    onImageGenerated,
    onVideoGenerated,
    onCanvasSync,
    activeSessionIdRef,
    reloadMessages,
    updateSessionMessages,
    setStreaming,
    initialPrompt,
  ]);

  // ── Collapsed state ──
  // Note: We no longer return null here, AnimatePresence handles the exit animation

  // Shared event isolation — prevent keyboard/clipboard events from bleeding
  // into Excalidraw canvas when the sidebar has focus.
  const eventIsolationProps = {
    onKeyDown: (e: React.KeyboardEvent) => e.stopPropagation(),
    onKeyUp: (e: React.KeyboardEvent) => e.stopPropagation(),
    onCopy: (e: React.ClipboardEvent) => e.stopPropagation(),
    onCut: (e: React.ClipboardEvent) => e.stopPropagation(),
    onPaste: (e: React.ClipboardEvent) => e.stopPropagation(),
    onWheel: (e: React.WheelEvent) => e.stopPropagation(),
  };

  // The inner panel content is shared across all breakpoints.
  // Extracted as a variable to avoid duplicating the chat UI tree
  // between overlay (mobile/tablet) and inline (desktop) render paths.
  const panelContent = (
    <>
      {/* Header */}
      <div className="flex min-h-[48px] items-center justify-between pl-4 pr-2">
        <div className="flex items-center gap-1 min-w-0">
          <h2 className="text-sm font-semibold text-foreground shrink-0">
            Loomic Agent
          </h2>
          {!sessionsLoading && (
            <SessionSelector
              sessions={sessions}
              activeSessionId={activeSessionId}
              onSelect={handleSelectSession}
              onNewChat={handleNewChat}
              onDelete={handleDeleteSession}
            />
          )}
        </div>
        <button
          type="button"
          onClick={onToggle}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors shrink-0"
          title="Collapse panel"
        >
          <svg
            aria-hidden="true"
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
          >
            <path
              d="M4 3.25a.75.75 0 0 1 .75.75v16a.75.75 0 0 1-1.5 0V4A.75.75 0 0 1 4 3.25m9.47 2.22a.75.75 0 0 1 1.06 0l6 6a.75.75 0 0 1 0 1.06l-6 6a.75.75 0 1 1-1.06-1.06l4.72-4.72H8a.75.75 0 0 1 0-1.5h10.19l-4.72-4.72a.75.75 0 0 1 0-1.06"
              fill="currentColor"
            />
          </svg>
        </button>
      </div>

      {/* Disconnected banner */}
      {!ws.connected && (
        <div className="flex items-center gap-2 px-4 py-2 bg-muted border-b border-border">
          <div className="h-2 w-2 rounded-full bg-red-500 animate-[pulse_1.2s_ease-in-out_infinite]" />
          <span className="text-[11px] text-muted-foreground">
            连接已断开，正在重连...
          </span>
        </div>
      )}

      {/* Messages */}
      <ErrorBoundary
        onError={(err) =>
          console.error("[chat-sidebar] message area render crashed:", err)
        }
      >
        <div
          className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col gap-6 px-4 py-4"
          aria-live="polite"
          aria-relevant="additions"
        >
          {sessionsLoading || messagesLoading ? (
            <div className="flex h-full items-center justify-center">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-foreground" />
            </div>
          ) : messages.length === 0 ? (
            <ChatSkills onSend={handleSend} />
          ) : (
            messages.map((msg) => (
              <ChatMessage
                key={msg.id}
                role={msg.role}
                contentBlocks={msg.contentBlocks}
                accessToken={accessToken}
                {...(msg.startTime ? { startTime: msg.startTime } : {})}
                isStreaming={
                  streaming &&
                  msg.role === "assistant" &&
                  msg === messages[messages.length - 1]
                }
              />
            ))
          )}
          <div ref={messagesEndRef} />
        </div>
      </ErrorBoundary>

      {/* Input */}
      <div className="relative">
        {atQuery !== null && (
          <MessageMentionPicker
            items={mentionPickerItems}
            query={atQuery}
            onSelect={(item) => {
              handleMentionSelect(item);
              setAtQuery(null);
            }}
            onClose={() => setAtQuery(null)}
          />
        )}
        {slashQuery !== null && (
          <SkillCommandPicker
            items={skillCommandItems}
            query={slashQuery}
            onSelect={handleSkillSelect}
            onClose={() => setSlashQuery(null)}
          />
        )}
        <ChatInput
          ref={chatInputRef}
          onSend={handleSend}
          disabled={streaming || sessionsLoading}
          attachments={imageAttachments}
          onAddFiles={addFiles}
          onRemoveAttachment={handleRemoveAttachment}
          onRetryAttachment={retryUpload}
          isUploading={isUploading}
          onAtQuery={setAtQuery}
          onSlashQuery={setSlashQuery}
        />
      </div>
    </>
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

  // ── Mobile / Tablet: full-screen overlay with backdrop ──
  if (isOverlay) {
    return (
      <>
        <button
          type="button"
          aria-label="Close chat panel"
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] animate-in fade-in duration-200"
          onClick={onToggle}
        />
        {/* Chat panel — full screen on mobile, fixed-width drawer on tablet */}
        <div
          className={
            breakpoint === "mobile"
              ? "fixed inset-0 z-50 flex flex-col bg-card animate-in slide-in-from-right duration-250"
              : "fixed inset-y-0 right-0 z-50 flex w-[400px] flex-col border-l border-border bg-card shadow-2xl animate-in slide-in-from-right duration-250"
          }
          {...eventIsolationProps}
        >
          {panelContent}
        </div>
        {creditDialogEl}
      </>
    );
  }

  // ── Desktop: inline side-by-side with resize handle ──
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          className="absolute right-0 top-0 z-30 flex h-full shrink-0 overflow-hidden"
          style={{ width: sidebarWidth }}
          initial="closed"
          animate="open"
          exit="closed"
          variants={sidebarVariants}
          {...eventIsolationProps}
        >
          <motion.div
            className="flex h-full w-full"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}
          >
            {/* Resize handle -- supports mouse, touch, and keyboard (ArrowLeft/ArrowRight) */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize chat panel"
              aria-valuenow={sidebarWidth}
              aria-valuemin={SIDEBAR_MIN}
              aria-valuemax={SIDEBAR_MAX}
              tabIndex={0}
              className="w-2 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-border/30 active:bg-border/50 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onMouseDown={handleMouseDown}
              onTouchStart={handleTouchStart}
              onKeyDown={handleResizeKeyDown}
            />
            <div className="flex flex-1 flex-col bg-card min-w-0 border-l border-border">{panelContent}</div>
          </motion.div>
          {creditDialogEl}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

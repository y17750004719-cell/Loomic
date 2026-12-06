"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type {
  ActivityMeta,
  ChatSessionSummary,
  ContentBlock,
} from "@loomic/shared";
import type { ChatMessage as ChatMessageData } from "@loomic/shared";
import {
  createSession,
  deleteSession as deleteSessionApi,
  fetchMessages,
  fetchSessions,
  updateSessionTitle,
} from "../lib/server-api";

// ── Types ────────────────────────────────────────────────────

export type Message = {
  id: string;
  role: "user" | "assistant";
  contentBlocks: ContentBlock[];
  pending?: boolean;
  startTime?: number; // Unix timestamp when run.started
  activityMeta?: ActivityMeta;
};

// ── LRU message cache ────────────────────────────────────────
// Limits memory usage by evicting the least-recently-accessed
// session's messages when the cache exceeds MAX_CACHED_SESSIONS.

const MAX_CACHED_SESSIONS = 10;

type LRUMessageCache = {
  get(sessionId: string): Message[] | undefined;
  set(sessionId: string, messages: Message[]): void;
  delete(sessionId: string): void;
};

function createLRUMessageCache(): LRUMessageCache {
  // Map preserves insertion order; we move accessed keys to the end.
  const cache = new Map<string, Message[]>();

  return {
    get(sessionId) {
      const value = cache.get(sessionId);
      if (value !== undefined) {
        // Move to end (most recently used)
        cache.delete(sessionId);
        cache.set(sessionId, value);
      }
      return value;
    },

    set(sessionId, messages) {
      // Delete first so re-insert moves to end
      cache.delete(sessionId);
      cache.set(sessionId, messages);

      // Evict oldest if over capacity
      if (cache.size > MAX_CACHED_SESSIONS) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) {
          cache.delete(oldest);
        }
      }
    },

    delete(sessionId) {
      cache.delete(sessionId);
    },
  };
}

// ── Helpers ──────────────────────────────────────────────────

export function mapServerMessages(
  serverMessages: ChatMessageData[],
): Message[] {
  return serverMessages.map((m) => {
    const blocks: ContentBlock[] = m.contentBlocks?.length
      ? m.contentBlocks
      : m.content
        ? [{ type: "text", text: m.content }]
        : [];
    // Persisted replies are final; live tool state arrives through stream events.
    const contentBlocks = blocks.map((block) =>
      block.type === "tool" && block.status === "running"
        ? {
            ...block,
            status: "completed" as const,
            outputSummary: "处理失败：历史工具调用未收到结果，请重新发起请求。",
          }
        : block,
    );
    return {
      id: m.id,
      role: m.role,
      contentBlocks,
      ...(m.activityMeta ? { activityMeta: m.activityMeta } : {}),
    };
  });
}

// ── Hook ─────────────────────────────────────────────────────

type UseChatSessionsOptions = {
  canvasId: string;
  accessToken: string;
  initialSessionId?: string | undefined;
  onSessionChange?: ((sessionId: string) => void) | undefined;
};

export function useChatSessions({
  canvasId,
  accessToken,
  initialSessionId,
  onSessionChange,
}: UseChatSessionsOptions) {
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);

  // Refs to avoid stale closures in callbacks
  const accessTokenRef = useRef(accessToken);
  accessTokenRef.current = accessToken;
  const activeSessionIdRef = useRef(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const messageRequest = useRef(0);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const onSessionChangeRef = useRef(onSessionChange);
  onSessionChangeRef.current = onSessionChange;
  const initializedCanvasIdRef = useRef<string | null>(null);

  // LRU message cache (replaces unbounded Record)
  const msgCacheRef = useRef<LRUMessageCache>(createLRUMessageCache());

  // ── Update messages for a specific session ──
  // Always writes to cache; only syncs to React state if the session is visible.
  const updateSessionMessages = useCallback(
    (targetSessionId: string, updater: (prev: Message[]) => Message[]) => {
      const prev = msgCacheRef.current.get(targetSessionId) ?? [];
      const next = updater(prev);
      msgCacheRef.current.set(targetSessionId, next);
      if (activeSessionIdRef.current === targetSessionId) {
        setMessages(next);
      }
    },
    [],
  );

  const selectSession = useCallback((sessionId: string) => {
    messageRequest.current++;
    activeSessionIdRef.current = sessionId;
    setActiveSessionId(sessionId);
    setMessages(msgCacheRef.current.get(sessionId) ?? []);
    setMessagesLoading(false);
  }, []);

  const loadMessages = useCallback(
    async (sessionId: string, { reload = false } = {}) => {
      if (activeSessionIdRef.current !== sessionId) return;
      const request = ++messageRequest.current;
      const existing = new Map(
        msgCacheRef.current
          .get(sessionId)
          ?.map((message) => [message.id, message]),
      );
      const isCurrent = () =>
        request === messageRequest.current &&
        activeSessionIdRef.current === sessionId;
      if (!reload) setMessagesLoading(true);
      try {
        const { messages } = await fetchMessages(
          accessTokenRef.current,
          sessionId,
        );
        if (!isCurrent() || (reload && !messages.length)) return;
        const mapped = mapServerMessages(messages);
        const serverIds = new Set(mapped.map(({ id }) => id));
        updateSessionMessages(sessionId, (previous) => [
          ...mapped,
          ...previous.filter(
            (message) =>
              !serverIds.has(message.id) &&
              (message.pending || message !== existing.get(message.id)),
          ),
        ]);
      } catch (err) {
        if (isCurrent())
          console.warn("[chat] Failed to load session messages:", err);
      } finally {
        if (isCurrent()) setMessagesLoading(false);
      }
    },
    [updateSessionMessages],
  );

  const reloadMessages = useCallback(
    (sessionId: string) => loadMessages(sessionId, { reload: true }),
    [loadMessages],
  );

  // ── Load sessions on mount ──
  useEffect(() => {
    // Reflecting the selected session in the URL must not replace a live reply.
    if (
      initializedCanvasIdRef.current === canvasId &&
      initialSessionId === activeSessionIdRef.current
    )
      return;
    let cancelled = false;

    async function init() {
      const token = accessTokenRef.current;
      setSessionsLoading(true);
      try {
        const res = await fetchSessions(token, canvasId);
        if (cancelled) return;

        if (res.sessions.length > 0) {
          setSessions(res.sessions);
          const target = initialSessionId
            ? res.sessions.find(
                (s: ChatSessionSummary) => s.id === initialSessionId,
              )
            : res.sessions[0];
          if (!target) return;
          selectSession(target.id);
          await loadMessages(target.id);
          if (cancelled || activeSessionIdRef.current !== target.id) return;
          initializedCanvasIdRef.current = canvasId;
          onSessionChangeRef.current?.(target.id);
        } else {
          const created = await createSession(token, canvasId);
          if (cancelled) return;
          setSessions([created.session]);
          selectSession(created.session.id);
          initializedCanvasIdRef.current = canvasId;
          onSessionChangeRef.current?.(created.session.id);
        }
      } catch {
        // Session loading failed — remain in empty state
      } finally {
        if (!cancelled) setSessionsLoading(false);
      }
    }

    void init();
    return () => {
      cancelled = true;
      if (initializedCanvasIdRef.current !== canvasId) messageRequest.current++;
    };
    // Token refreshes do not reload sessions; the initial session URL does.
  }, [canvasId, initialSessionId, loadMessages, selectSession]);

  // ── Session switch ──
  const handleSelectSession = useCallback(
    async (sessionId: string) => {
      if (sessionId === activeSessionIdRef.current) return;
      if (streaming) setStreaming(false);
      const cached = msgCacheRef.current.get(sessionId);
      selectSession(sessionId);
      onSessionChangeRef.current?.(sessionId);
      if (!cached?.length) await loadMessages(sessionId);
    },
    [loadMessages, selectSession, streaming],
  );

  // ── New chat ──
  const handleNewChat = useCallback(async () => {
    if (streaming) setStreaming(false);
    try {
      const res = await createSession(accessTokenRef.current, canvasId);
      setSessions((prev) => [res.session, ...prev]);
      selectSession(res.session.id);
      onSessionChangeRef.current?.(res.session.id);
    } catch {
      // Silently fail
    }
  }, [canvasId, selectSession, streaming]);

  // ── Delete session ──
  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      if (streaming || !sessionId) return;
      const token = accessTokenRef.current;
      const remaining = sessionsRef.current.filter((s) => s.id !== sessionId);

      if (remaining.length === 0) {
        try {
          const res = await createSession(token, canvasId);
          setSessions([res.session]);
          selectSession(res.session.id);
          onSessionChangeRef.current?.(res.session.id);
        } catch {
          return;
        }
      } else {
        setSessions(remaining);
        if (sessionId === activeSessionIdRef.current) {
          const next = remaining[0];
          if (!next) return;
          selectSession(next.id);
          onSessionChangeRef.current?.(next.id);
          void loadMessages(next.id);
        }
      }

      // Delete in background
      deleteSessionApi(token, sessionId).catch(() => {
        fetchSessions(token, canvasId)
          .then((res) => setSessions(res.sessions))
          .catch(() => {});
      });

      // Clean up cached messages for deleted session
      msgCacheRef.current.delete(sessionId);
    },
    [canvasId, loadMessages, selectSession, streaming],
  );

  // ── Auto-title first message ──
  const autoTitleSession = useCallback((text: string) => {
    const currentSessionId = activeSessionIdRef.current;
    if (!currentSessionId) return;
    const isFirstMessage = messagesRef.current.length === 0;
    if (!isFirstMessage) return;

    const title = text.length > 50 ? `${text.slice(0, 47)}...` : text;
    void updateSessionTitle(accessTokenRef.current, currentSessionId, title);
    setSessions((prev) =>
      prev.map((s) => (s.id === currentSessionId ? { ...s, title } : s)),
    );
  }, []);

  return {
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
  };
}

"use client";

import type {
  ChatSessionSummary,
  MessageMention,
  SessionStats,
} from "@loomic/shared";
import { AnimatePresence } from "framer-motion";
import React from "react";

import { useAgentModel } from "../hooks/use-agent-model";
import type { Message } from "../hooks/use-chat-sessions";
import { useContextStatus } from "../hooks/use-context-status";
import type {
  ImageAttachmentState,
  ReadyAttachment,
} from "../hooks/use-image-attachments";
import type { MessageQueueAPI } from "../hooks/use-message-queue";
import {
  MessageMentionPicker,
  type MessageMentionPickerItem,
} from "./canvas-image-picker";
import type { ChatInputHandle } from "./chat-input";
import { ChatInput } from "./chat-input";
import { ChatSkills } from "./chat-skills";
import { MessageThread } from "./chat/message-thread";
import { ErrorBoundary } from "./error-boundary";
import { MessageQueueIndicator } from "./message-queue-indicator";
import { MessageQueuePanel } from "./message-queue-panel";
import {
  MessageQueueRecovery,
  type QueueRecovery,
} from "./message-queue-recovery";
import { SessionSelector } from "./session-selector";
import {
  type SkillCommandItem,
  SkillCommandPicker,
} from "./skill-command-picker";
import { useToast } from "./toast";
import { useConfirmDialog } from "./ui/confirm-dialog";

type ChatSidebarPanelProps = Pick<
  React.ComponentProps<typeof ChatInput>,
  | "activeModelInfo"
  | "thinkingEffort"
  | "onThinkingEffortChange"
  | "onReorderAttachments"
  | "onRestoreAttachments"
  | "highlightedAttachment"
> & {
  messageQueue: MessageQueueAPI;
  queueRecovery: QueueRecovery;
  onQueued: () => void;
  accessToken: string;
  sessionStats?: SessionStats | undefined;
  sessions: ChatSessionSummary[];
  activeSessionId: string | null;
  messages: Message[];
  sessionsLoading: boolean;
  messagesLoading: boolean;
  streaming: boolean;
  connected: boolean;
  inputRef: React.RefObject<ChatInputHandle | null>;
  attachments: ImageAttachmentState[];
  isUploading: boolean;
  mentionItems: MessageMentionPickerItem[];
  skillItems: SkillCommandItem[];
  atQuery: string | null;
  slashQuery: string | null;
  onToggle: () => void;
  onSelectSession: (sessionId: string) => void;
  onNewChat: () => void;
  onDeleteSession: (sessionId: string) => void;
  onSend: (text: string) => Promise<void>;
  onStop: () => void;
  onAddFiles: (files: File[]) => ImageAttachmentState[] | undefined;
  onRemoveAttachment: (id: string) => void;
  onRetryAttachment: (id: string) => void;
  onAtQuery: (query: string | null) => void;
  onSlashQuery: (query: string | null) => void;
  onMentionSelect: (item: MessageMentionPickerItem) => void;
  onSkillSelect: (item: SkillCommandItem) => void;
  initialSendIssue?: string | null;
  onRetryInitialSend?: () => void;
  onSendInitialWithDefault?: () => void;
};

export function ChatSidebarPanel(props: ChatSidebarPanelProps) {
  const {
    messageQueue,
    queueRecovery,
    onQueued,
    accessToken,
    sessionStats,
    sessions,
    activeSessionId,
    messages,
    sessionsLoading,
    messagesLoading,
    streaming,
    connected,
    inputRef,
    attachments,
    isUploading,
    mentionItems,
    skillItems,
    atQuery,
    slashQuery,
    onToggle,
    onSelectSession,
    onNewChat,
    onDeleteSession,
    onSend,
    onStop,
    onAddFiles,
    onRemoveAttachment,
    onRetryAttachment,
    onAtQuery,
    onSlashQuery,
    onMentionSelect,
    onSkillSelect,
    initialSendIssue,
    onRetryInitialSend,
    onSendInitialWithDefault,
  } = props;
  const messagesEndRef = React.useRef<HTMLDivElement>(null);
  const [showQueuePanel, setShowQueuePanel] = React.useState(false);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const { toast } = useToast();
  const { model } = useAgentModel();
  const contextStatus = useContextStatus(messages, model);
  const previousSession = React.useRef(activeSessionId);
  React.useEffect(() => {
    if (previousSession.current === activeSessionId) return;
    previousSession.current = activeSessionId;
    setShowQueuePanel(false);
  }, [activeSessionId]);
  const confirmQueueClear = React.useCallback(() => {
    const clear = () => {
      queueRecovery.clear();
      setShowQueuePanel(false);
    };
    if (messageQueue.isEmpty) {
      clear();
      return true;
    }
    return confirm({
      title: "清空待发送队列",
      description: `当前还有 ${messageQueue.length} 条待发送消息，切换或关闭会话将清空这些消息，是否继续？`,
      confirmLabel: "清空并继续",
      destructive: true,
    }).then((confirmed) => {
      if (confirmed) clear();
      return confirmed;
    });
  }, [confirm, messageQueue, queueRecovery]);
  const withQueueConfirmation = React.useCallback(
    (action: () => void) => {
      const confirmed = confirmQueueClear();
      if (typeof confirmed === "boolean") {
        if (confirmed) action();
      } else {
        void confirmed.then((proceed) => {
          if (proceed) action();
        });
      }
    },
    [confirmQueueClear],
  );
  const selectSession = React.useCallback(
    (sessionId: string) => {
      if (sessionId !== activeSessionId)
        withQueueConfirmation(() => onSelectSession(sessionId));
    },
    [activeSessionId, onSelectSession, withQueueConfirmation],
  );
  const newChat = React.useCallback(
    () => withQueueConfirmation(onNewChat),
    [onNewChat, withQueueConfirmation],
  );
  const deleteSession = React.useCallback(
    (sessionId: string) => {
      if (sessionId !== activeSessionId) onDeleteSession(sessionId);
      else withQueueConfirmation(() => onDeleteSession(sessionId));
    },
    [activeSessionId, onDeleteSession, withQueueConfirmation],
  );
  const handleEditQueueMessage = React.useCallback(
    (id: string) => {
      const message = messageQueue.queue.find((item) => item.id === id);
      if (!message || message.status === "sending") return;
      if (!inputRef.current?.restoreDraft?.(message)) return;
      messageQueue.remove(id);
      setShowQueuePanel(false);
      toast("Message loaded to input");
    },
    [messageQueue, inputRef, toast],
  );
  // Scroll when a new message is appended; the callback intentionally only
  // reads the stable ref while the count is the trigger.
  // biome-ignore lint/correctness/useExhaustiveDependencies: message count is the intended trigger.
  React.useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  return (
    <>
      {confirmDialog}
      <div className="flex min-h-[48px] items-center justify-between pl-4 pr-2">
        <div className="flex min-w-0 items-center gap-1">
          <h2 className="shrink-0 text-sm font-semibold text-foreground">
            Loomic Agent
          </h2>
          {!sessionsLoading && (
            <SessionSelector
              sessions={sessions}
              activeSessionId={activeSessionId}
              onSelect={selectSession}
              onNewChat={newChat}
              onDelete={deleteSession}
            />
          )}
        </div>
        <button
          type="button"
          onClick={onToggle}
          className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title="Collapse panel"
          aria-label="Collapse panel"
        >
          ×
        </button>
      </div>
      {!connected && (
        <div className="flex items-center gap-2 border-b border-border bg-muted px-4 py-2">
          <div className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
          <span className="text-[11px] text-muted-foreground">
            连接已断开，正在重连...
          </span>
        </div>
      )}
      <ErrorBoundary
        onError={(error) =>
          console.error("[chat-sidebar] message area render crashed:", error)
        }
      >
        <div
          className="flex flex-1 flex-col gap-6 overflow-y-auto overflow-x-hidden px-4 py-4"
          aria-live="polite"
          aria-relevant="additions"
        >
          {sessionsLoading || messagesLoading ? (
            <div className="flex h-full items-center justify-center">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-foreground" />
            </div>
          ) : messages.length === 0 ? (
            <ChatSkills onSend={(text) => void onSend(text)} />
          ) : (
            <MessageThread
              messages={messages}
              accessToken={accessToken}
              streaming={streaming}
            />
          )}
          <div ref={messagesEndRef} />
        </div>
      </ErrorBoundary>
      <div className="relative">
        <MessageQueueRecovery
          recovery={queueRecovery}
          busy={streaming || !connected}
        />
        {initialSendIssue && (
          <div
            role="alert"
            className="mb-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
          >
            <p>{initialSendIssue}</p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="underline"
                disabled={streaming}
                onClick={onRetryInitialSend}
              >
                重试
              </button>
              <button
                type="button"
                className="underline"
                disabled={streaming || !connected || !activeSessionId}
                onClick={onSendInitialWithDefault}
              >
                按默认模型发送
              </button>
            </div>
          </div>
        )}
        <AnimatePresence>
          {showQueuePanel && !messageQueue.isEmpty && (
            <MessageQueuePanel
              queue={messageQueue.queue}
              onRemove={messageQueue.remove}
              onEdit={handleEditQueueMessage}
              onClose={() => setShowQueuePanel(false)}
            />
          )}
        </AnimatePresence>
        <MessageQueueIndicator
          queueLength={messageQueue.length}
          expanded={showQueuePanel}
          onViewQueue={() => setShowQueuePanel((open) => !open)}
        />
        {atQuery !== null && (
          <MessageMentionPicker
            items={mentionItems}
            query={atQuery}
            onSelect={onMentionSelect}
            onClose={() => onAtQuery(null)}
          />
        )}
        {slashQuery !== null && (
          <SkillCommandPicker
            items={skillItems}
            query={slashQuery}
            onSelect={onSkillSelect}
            onClose={() => onSlashQuery(null)}
          />
        )}
        <ChatInput
          contextStatus={contextStatus}
          sessionStats={sessionStats}
          ref={inputRef}
          onSend={(text) => void onSend(text)}
          onStop={streaming && connected ? onStop : undefined}
          disabled={
            sessionsLoading || messagesLoading || !activeSessionId || !connected
          }
          streaming={streaming || queueRecovery.paused}
          messageQueue={messageQueue}
          onQueued={onQueued}
          attachments={attachments}
          activeModelInfo={props.activeModelInfo}
          thinkingEffort={props.thinkingEffort}
          onThinkingEffortChange={props.onThinkingEffortChange}
          onReorderAttachments={props.onReorderAttachments}
          onRestoreAttachments={props.onRestoreAttachments}
          highlightedAttachment={props.highlightedAttachment}
          onAddFiles={onAddFiles}
          onRemoveAttachment={onRemoveAttachment}
          onRetryAttachment={onRetryAttachment}
          isUploading={isUploading}
          onAtQuery={onAtQuery}
          onSlashQuery={onSlashQuery}
        />
      </div>
    </>
  );
}

"use client";

import { motion } from "framer-motion";
import React, { useMemo } from "react";

import type { ContentBlock, ToolArtifact, ToolBlock } from "@loomic/shared";
import { AgentStatusBar } from "./chat/agent-status-bar";
import { ImagePill } from "./chat/image-lightbox";
import { MarkdownRenderer } from "./chat/markdown-renderer";
import { MentionPill } from "./chat/mention-pill";
import { ThinkingBlockView } from "./chat/thinking-block-view";
import { ToolCallGroup } from "./chat/tool-call-group";

// Re-export types for backward compatibility with existing consumers
export type { ContentBlock, ToolArtifact };

/** @deprecated Use ToolBlock from @loomic/shared instead */
export type ToolActivity = ToolBlock;

/* ------------------------------------------------------------------ */
/*  ChatMessage                                                        */
/* ------------------------------------------------------------------ */

type ChatMessageProps = {
  role: "user" | "assistant";
  contentBlocks: ContentBlock[];
  isStreaming?: boolean;
  accessToken?: string;
  startTime?: number; // Unix timestamp when run.started
};

/**
 * Top-level chat message component.
 *
 * Memoized with a custom comparator: skips re-render when contentBlocks
 * reference and isStreaming flag are unchanged. During streaming, only the
 * actively-streaming message receives new contentBlocks arrays; all prior
 * messages keep the same reference and skip rendering entirely.
 *
 * Sub-components (MarkdownRenderer, ToolBlockView, ThinkingBlockView) are
 * each independently memoized for fine-grained update control.
 */
export const ChatMessage = React.memo(
  function ChatMessage({
    role,
    contentBlocks,
    isStreaming,
    accessToken,
    startTime,
  }: ChatMessageProps) {
    const isUser = role === "user";

    if (isUser) {
      return (
        <UserMessage
          contentBlocks={contentBlocks}
          {...(accessToken ? { accessToken } : {})}
        />
      );
    }

    return (
      <AssistantMessage
        contentBlocks={contentBlocks}
        isStreaming={isStreaming ?? false}
        {...(accessToken ? { accessToken } : {})}
        {...(startTime != null ? { startTime } : {})}
      />
    );
  },
  (prev, next) => {
    // Custom comparator: referential equality on contentBlocks is sufficient
    // because updateSessionMessages always creates a new array when content changes
    return (
      prev.role === next.role &&
      prev.contentBlocks === next.contentBlocks &&
      prev.isStreaming === next.isStreaming &&
      prev.accessToken === next.accessToken &&
      prev.startTime === next.startTime
    );
  },
);

/* ------------------------------------------------------------------ */
/*  UserMessage                                                        */
/* ------------------------------------------------------------------ */

const UserMessage = React.memo(function UserMessage({
  contentBlocks,
  accessToken,
}: {
  contentBlocks: ContentBlock[];
  accessToken?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="flex w-full flex-col items-end gap-2 pl-10"
    >
      {contentBlocks.length > 0 && (
        <div className="inline-block max-w-full cursor-text select-text rounded-xl bg-muted px-3 py-2.5 whitespace-pre-wrap break-words text-sm font-medium leading-6 text-foreground [word-break:break-word]">
          {contentBlocks.map((block, idx) => {
            if (block.type === "text") return block.text;
            if (block.type === "mention")
              return (
                <MentionPill
                  key={`mention-${block.id}`}
                  mention={block}
                  {...(accessToken ? { accessToken } : {})}
                />
              );
            if (block.type === "image") {
              return (
                <ImagePill
                  key={`image-${block.assetId}-${idx}`}
                  src={block.url}
                  name={block.name ?? `image-${idx + 1}`}
                  {...(block.source !== "canvas-ref"
                    ? { assetId: block.assetId }
                    : {})}
                  {...(accessToken ? { accessToken } : {})}
                />
              );
            }
            return null;
          })}
        </div>
      )}
    </motion.div>
  );
});

/* ------------------------------------------------------------------ */
/*  AssistantMessage                                                    */
/* ------------------------------------------------------------------ */

const AssistantMessage = React.memo(function AssistantMessage({
  contentBlocks,
  isStreaming,
  accessToken,
  startTime,
}: {
  contentBlocks: ContentBlock[];
  isStreaming: boolean;
  accessToken?: string;
  startTime?: number;
}) {
  // Find the last text block index for streaming cursor placement
  const lastTextIdx = useMemo(() => {
    for (let i = contentBlocks.length - 1; i >= 0; i--) {
      const block = contentBlocks[i];
      if (block?.type === "text") return i;
    }
    return -1;
  }, [contentBlocks]);

  const blocksWithKeys = useMemo(() => {
    const occurrences = new Map<ContentBlock["type"], number>();
    const items: {
      block: ContentBlock;
      key: string;
      index: number;
      tools?: ToolBlock[];
    }[] = [];

    for (const [index, block] of contentBlocks.entries()) {
      if (block.type === "context_status") continue;
      if (block.type === "tool") {
        const previous = items.at(-1);
        if (previous?.tools) {
          previous.tools.push(block);
        } else {
          items.push({
            block,
            key: `tool-${block.toolCallId}`,
            index,
            tools: [block],
          });
        }
        continue;
      }
      if (block.type === "image") {
        items.push({ block, key: `image-${block.assetId}`, index });
        continue;
      }
      if (block.type === "mention") {
        items.push({ block, key: `mention-${block.id}`, index });
        continue;
      }

      const occurrence = occurrences.get(block.type) ?? 0;
      occurrences.set(block.type, occurrence + 1);
      items.push({ block, key: `${block.type}-${occurrence}`, index });
    }
    return items;
  }, [contentBlocks]);

  return (
    <motion.div
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className="flex w-full flex-col gap-2 pr-10"
    >
      {blocksWithKeys.map(({ block, key, index: idx, tools }) => {
        if (tools) {
          return (
            <ToolCallGroup
              key={key}
              blocks={tools}
              {...(accessToken ? { accessToken } : {})}
            />
          );
        }
        if (block.type === "context_status") return null;
        if (block.type === "system_notice") {
          if (block.details)
            return (
              <details
                key={key}
                className="text-xs leading-5 text-muted-foreground"
              >
                <summary className="cursor-pointer">{block.message}</summary>
                <p>
                  整理了 {block.details.compactedMessageCount} 条消息，约{" "}
                  {block.details.beforeTokens.toLocaleString()} →{" "}
                  {block.details.afterTokens.toLocaleString()} tokens；保留{" "}
                  {block.details.retainedMessageCount} 条近期消息。
                </p>
              </details>
            );
          return (
            <output
              key={key}
              className="text-xs leading-5 text-muted-foreground"
            >
              {block.message}
            </output>
          );
        }
        if (block.type === "thinking") {
          return (
            <ThinkingBlockView
              key={key}
              thinking={block.thinking}
              isStreaming={isStreaming && idx === contentBlocks.length - 1}
            />
          );
        }

        if (block.type === "text") {
          const showCursor = isStreaming && idx === lastTextIdx;
          return (
            <MarkdownRenderer
              key={key}
              text={block.text}
              showCursor={showCursor}
            />
          );
        }

        // ImageBlock -- skip in assistant messages (user-side only)
        return null;
      })}
      {isStreaming && startTime && (
        <AgentStatusBar startTime={startTime} contentBlocks={contentBlocks} />
      )}
    </motion.div>
  );
});

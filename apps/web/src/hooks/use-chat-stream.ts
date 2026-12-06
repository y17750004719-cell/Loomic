"use client";

import { useCallback } from "react";

import {
  type StreamEvent,
  type ToolBlock,
  compactionNotice,
  normalizeLoomicError,
} from "@loomic/shared";
import { sanitizeErrorMessage } from "../lib/error-message";
import type { Message } from "./use-chat-sessions";

type MessageUpdater = (
  targetSessionId: string,
  updater: (prev: Message[]) => Message[],
) => void;

/**
 * Extracts the stream event handling logic into a reusable hook.
 * Used by both the main send flow and the reconnection resume flow,
 * eliminating the ~70 lines of duplicated event-handling code.
 */
export function useChatStream(updateSessionMessages: MessageUpdater) {
  /**
   * Apply a single StreamEvent to the assistant message identified by assistantId
   * in the given session. This is the single source of truth for how events
   * mutate the message list.
   *
   * Edge case handling:
   * - Empty deltas are ignored to prevent unnecessary re-renders
   * - Missing assistantId in message list is tolerated (logged, not thrown)
   * - Duplicate tool.started events for the same toolCallId are safely deduplicated
   * - Unknown event types from newer server versions are silently ignored
   */
  const applyStreamEvent = useCallback(
    (event: StreamEvent, assistantId: string, sessionId: string) => {
      if (!assistantId || !sessionId) {
        console.warn(
          "[chat-stream] applyStreamEvent called with missing ids:",
          {
            assistantId,
            sessionId,
            eventType: event.type,
          },
        );
        return;
      }

      const update = (updater: (prev: Message[]) => Message[]) =>
        updateSessionMessages(sessionId, updater);

      switch (event.type) {
        case "context.updated": {
          update((prev) =>
            prev.map((message) =>
              message.id !== assistantId
                ? message
                : {
                    ...message,
                    contentBlocks: [
                      { type: "context_status", status: event.status },
                      ...message.contentBlocks.filter(
                        (block) => block.type !== "context_status",
                      ),
                    ],
                  },
            ),
          );
          break;
        }
        case "context.compacted": {
          update((prev) =>
            prev.map((m) => {
              if (
                m.id !== assistantId ||
                m.contentBlocks.some(
                  (block) =>
                    block.type === "system_notice" &&
                    block.timestamp === event.timestamp,
                )
              )
                return m;
              return {
                ...m,
                contentBlocks: [...m.contentBlocks, compactionNotice(event)],
              };
            }),
          );
          break;
        }
        case "run.started": {
          // Record the start time for status bar timing
          update((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              return { ...m, startTime: Date.parse(event.timestamp) };
            }),
          );
          break;
        }

        case "message.delta": {
          // Skip truly empty deltas -- they cause unnecessary re-renders
          const delta = event.delta;
          if (delta === undefined || delta === null) break;

          update((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              const blocks = [...m.contentBlocks];
              const last = blocks[blocks.length - 1];
              if (last && last.type === "text") {
                blocks[blocks.length - 1] = {
                  ...last,
                  text: last.text + delta,
                };
              } else {
                blocks.push({ type: "text", text: delta });
              }
              return { ...m, contentBlocks: blocks };
            }),
          );
          break;
        }

        case "thinking.delta": {
          const delta = event.delta;
          if (delta === undefined || delta === null) break;

          update((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              const blocks = [...m.contentBlocks];
              const last = blocks[blocks.length - 1];
              if (last && last.type === "thinking") {
                blocks[blocks.length - 1] = {
                  ...last,
                  thinking: last.thinking + delta,
                };
              } else {
                blocks.push({ type: "thinking", thinking: delta });
              }
              return { ...m, contentBlocks: blocks };
            }),
          );
          break;
        }

        case "tool.started":
          update((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              // Guard against duplicate tool.started events for the same toolCallId
              const alreadyExists = m.contentBlocks.some(
                (b) => b.type === "tool" && b.toolCallId === event.toolCallId,
              );
              if (alreadyExists) {
                console.warn(
                  "[chat-stream] duplicate tool.started for:",
                  event.toolCallId,
                );
                return m;
              }
              const newBlock: ToolBlock = {
                type: "tool",
                toolCallId: event.toolCallId,
                toolName: event.toolName,
                status: "running",
                ...(event.input ? { input: event.input } : {}),
              };
              return {
                ...m,
                contentBlocks: [...m.contentBlocks, newBlock],
              };
            }),
          );
          break;

        case "tool.completed":
          update((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              return {
                ...m,
                contentBlocks: m.contentBlocks.map((block) => {
                  if (
                    block.type === "tool" &&
                    block.toolCallId === event.toolCallId
                  ) {
                    return {
                      ...block,
                      status: "completed" as const,
                      output: event.output,
                      outputSummary: event.outputSummary,
                      ...(event.artifacts
                        ? { artifacts: event.artifacts }
                        : {}),
                    };
                  }
                  return block;
                }),
              };
            }),
          );
          break;

        case "run.failed":
          {
            const error = normalizeLoomicError(event.error);
            console.error("[chat-stream] run.failed:", {
              code: error.code,
              message: error.message,
            });
            update((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const reason = sanitizeErrorMessage(
                  error.message,
                  "处理过程中遇到问题，请重试。",
                );
                // Mark all running tool blocks as completed so spinners stop
                const blocks = m.contentBlocks.map((block) =>
                  block.type === "tool" && block.status === "running"
                    ? {
                        ...block,
                        status: "completed" as const,
                        outputSummary: `处理失败：${reason}`,
                      }
                    : block,
                );
                const last = blocks[blocks.length - 1];
                const failureText = `抱歉，处理失败：${reason}`;
                const alreadyReported = blocks.some(
                  (block) =>
                    block.type === "text" && block.text.includes(failureText),
                );
                if (alreadyReported) {
                  return { ...m, contentBlocks: blocks };
                }
                if (last?.type === "text") {
                  blocks[blocks.length - 1] = {
                    ...last,
                    text: `${last.text}\n\n${failureText}`,
                  };
                } else {
                  blocks.push({ type: "text" as const, text: failureText });
                }
                return {
                  ...m,
                  contentBlocks: blocks,
                };
              }),
            );
          }
          break;

        case "run.canceled":
          update((prev) =>
            prev.map((m) => {
              const last = m.contentBlocks.at(-1);
              if (
                m.id !== assistantId ||
                (last?.type === "text" && last.text === "已停止生成。")
              )
                return m;
              return {
                ...m,
                contentBlocks: [
                  ...m.contentBlocks.map((block) =>
                    block.type === "tool" && block.status === "running"
                      ? {
                          ...block,
                          status: "completed" as const,
                          outputSummary: "已停止生成。",
                        }
                      : block,
                  ),
                  { type: "text" as const, text: "已停止生成。" },
                ],
              };
            }),
          );
          break;

        case "run.completed":
          update((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m;
              return {
                ...m,
                contentBlocks: m.contentBlocks.map((block) =>
                  block.type === "tool" && block.status === "running"
                    ? {
                        ...block,
                        status: "completed" as const,
                        outputSummary:
                          "处理失败：Agent 已结束，但未收到工具结果。",
                      }
                    : block,
                ),
              };
            }),
          );
          break;

        default:
          // Unknown event types are silently ignored -- new event types may be
          // added server-side before the frontend is updated
          break;
      }

      if (
        (event.type === "run.completed" || event.type === "run.canceled") &&
        event.assistantMessageId
      ) {
        const savedId = event.assistantMessageId;
        update((messages) => {
          // Reconnect may have fetched the saved reply before replaying its terminal event.
          if (messages.some((message) => message.id === savedId))
            return messages.filter(
              (message) => message.id !== assistantId || message.id === savedId,
            );
          return messages.map((message) =>
            message.id === assistantId
              ? { ...message, id: savedId, pending: false }
              : message,
          );
        });
      }
    },
    [updateSessionMessages],
  );

  return { applyStreamEvent };
}

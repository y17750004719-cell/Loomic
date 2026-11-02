import type { ContentBlock } from "@loomic/shared";
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Message } from "../src/hooks/use-chat-sessions";
import { useChatStream } from "../src/hooks/use-chat-stream";

it("adds and deduplicates compaction notices without changing historical messages", () => {
  const historical: ContentBlock[] = [{ type: "text", text: "Past message" }];
  let messages: Message[] = [
    { id: "old", role: "user", contentBlocks: historical },
    { id: "assistant", role: "assistant", contentBlocks: [] },
  ];
  const hook = renderHook(() =>
    useChatStream((_session, update) => {
      messages = update(messages);
    }),
  );
  const event = {
    type: "context.compacted" as const,
    runId: "run",
    timestamp: "2026-11-02T12:00:00Z",
    metadata: {
      beforeTokens: 180000,
      afterTokens: 64000,
      compactedMessageCount: 20,
      retainedMessageCount: 6,
      historyVersion: 1,
    },
  };
  act(() => {
    hook.result.current.applyStreamEvent(event, "assistant", "session");
    hook.result.current.applyStreamEvent(event, "assistant", "session");
  });
  expect(messages[0]?.contentBlocks).toBe(historical);
  expect(messages[1]?.contentBlocks).toHaveLength(1);
  expect(messages[1]?.contentBlocks[0]).toMatchObject({
    type: "system_notice",
    noticeType: "compaction",
  });
  hook.unmount();
});

// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import type { ToolBlock } from "@loomic/shared";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { MessageThread } from "../src/components/chat/message-thread";
import type { Message } from "../src/hooks/use-chat-sessions";

afterEach(cleanup);

it("groups mixed tool calls between prose across stored assistant messages and stops at a user message", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  const user = userEvent.setup();
  const search: ToolBlock = {
    type: "tool",
    toolCallId: "search-1",
    toolName: "web_search",
    status: "completed",
    input: { query: "official docs" },
  };
  const messages: Message[] = [
    {
      id: "user-1",
      role: "user",
      contentBlocks: [{ type: "text", text: "查一下官方文档" }],
    },
    {
      id: "assistant-1",
      role: "assistant",
      contentBlocks: [{ type: "text", text: "先查资料" }, search],
    },
    {
      id: "assistant-2",
      role: "assistant",
      contentBlocks: [
        { ...search, toolCallId: "fetch-1", toolName: "web_fetch" },
        { ...search, toolCallId: "search-2" },
      ],
    },
    {
      id: "assistant-3",
      role: "assistant",
      contentBlocks: [
        { type: "text", text: "找到来源，再核对" },
        { ...search, toolCallId: "fetch-2", toolName: "web_fetch" },
      ],
    },
    {
      id: "assistant-4",
      role: "assistant",
      contentBlocks: [
        { ...search, toolCallId: "fetch-3", toolName: "web_fetch" },
        { type: "text", text: "核对完成" },
      ],
    },
    {
      id: "user-2",
      role: "user",
      contentBlocks: [{ type: "text", text: "再查一次" }],
    },
    {
      id: "assistant-5",
      role: "assistant",
      contentBlocks: [{ ...search, toolCallId: "search-3" }],
    },
  ];
  const props = {
    messages,
    streaming: false,
    sessionsLoading: false,
    messagesLoading: false,
    onSend: vi.fn(),
  };
  const { rerender } = render(<MessageThread {...props} />);
  expect(
    screen.getByRole("button", { name: "工具调用，3 次" }),
  ).toHaveAttribute("aria-expanded", "false");
  expect(
    screen.getByRole("button", { name: "工具调用，2 次" }),
  ).toHaveAttribute("aria-expanded", "false");
  expect(
    screen.getAllByRole("button", { name: "网页搜索：official docs，已完成" }),
  ).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "工具调用，3 次" }));
  expect(
    screen.getAllByRole("button", { name: "网页搜索：official docs，已完成" }),
  ).toHaveLength(3);
  const originalBlockCounts = messages.map(
    (message) => message.contentBlocks.length,
  );
  rerender(<MessageThread {...props} messages={[...messages]} />);
  expect(
    screen.getByRole("button", { name: "工具调用，3 次" }),
  ).toHaveAttribute("aria-expanded", "true");
  expect(messages.map((message) => message.contentBlocks.length)).toEqual(
    originalBlockCounts,
  );
  expect(screen.getByText("先查资料")).toBeInTheDocument();
  expect(screen.getByText("找到来源，再核对")).toBeInTheDocument();
  expect(screen.getByText("核对完成")).toBeInTheDocument();
});

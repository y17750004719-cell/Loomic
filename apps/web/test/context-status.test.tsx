import "@testing-library/jest-dom/vitest";
import type { ContextStatus } from "@loomic/shared";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ContextRing } from "../src/components/chat/context-ring";
import type { Message } from "../src/hooks/use-chat-sessions";
import { useChatStream } from "../src/hooks/use-chat-stream";
import {
  latestContextStatus,
  useContextStatus,
} from "../src/hooks/use-context-status";

vi.mock("../src/lib/server-api", () => ({
  fetchModels: vi.fn(async () => ({
    defaultModel: "gateway/chat:model",
    providers: [],
  })),
}));
const status: ContextStatus = {
  route: "gateway/chat:model",
  tokens: 90000,
  source: "provider-based",
  capacity: 200000,
  capacitySource: "configuration",
  inputBudget: 160000,
  outputReserve: 8192,
  updatedAt: "2026-11-03T12:00:00Z",
};
afterEach(cleanup);

it("shows percentage only for known capacity, with accessible expandable details", () => {
  const view = render(<ContextRing status={status} />);
  expect(screen.getByText("~90.0K")).toBeVisible();
  const summary = screen.getByLabelText(/45%/);
  fireEvent.click(summary);
  expect(summary.parentElement).toHaveAttribute("open");
  expect(screen.getByText(/依据最近一次供应商输入量/)).toBeVisible();
  const { capacity: _capacity, ...unknown } = status;
  view.rerender(
    <ContextRing status={{ ...unknown, capacitySource: "unknown" }} />,
  );
  expect(screen.getByLabelText(/模型容量未知/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/0%/)).toBeNull();
  view.rerender(<ContextRing />);
  expect(view.container).toBeEmptyDOMElement();
});

it("restores a persisted status and invalidates the entire snapshot on a route switch", async () => {
  const messages: Message[] = [
    {
      id: "a",
      role: "assistant",
      contentBlocks: [{ type: "context_status", status }],
    },
  ];
  expect(
    latestContextStatus(JSON.parse(JSON.stringify(messages)), status.route),
  ).toEqual(status);
  expect(latestContextStatus(messages, "other/chat:model")).toBeUndefined();
  const hook = renderHook(
    ({ route }: { route: string | null }) => useContextStatus(messages, route),
    { initialProps: { route: null as string | null } },
  );
  await waitFor(() => expect(hook.result.current).toEqual(status));
  hook.rerender({ route: "other/chat:model" });
  expect(hook.result.current).toBeUndefined();
});

it("updates one hidden status without splitting streamed text or mutating history", () => {
  const historical: Message = {
    id: "u",
    role: "user",
    contentBlocks: [{ type: "text", text: "goal" }],
  };
  let messages: Message[] = [
    historical,
    { id: "a", role: "assistant", contentBlocks: [] },
  ];
  const hook = renderHook(() =>
    useChatStream((_session, update) => {
      messages = update(messages);
    }),
  );
  act(() => {
    const send = hook.result.current.applyStreamEvent;
    send(
      {
        type: "message.delta",
        runId: "r",
        messageId: "m",
        delta: "hello",
        timestamp: status.updatedAt,
      },
      "a",
      "s",
    );
    send(
      {
        type: "context.updated",
        runId: "r",
        status,
        timestamp: status.updatedAt,
      },
      "a",
      "s",
    );
    send(
      {
        type: "message.delta",
        runId: "r",
        messageId: "m",
        delta: " world",
        timestamp: status.updatedAt,
      },
      "a",
      "s",
    );
    send(
      {
        type: "context.updated",
        runId: "r",
        status: { ...status, tokens: 91000 },
        timestamp: status.updatedAt,
      },
      "a",
      "s",
    );
  });
  expect(messages[0]).toBe(historical);
  expect(messages[1]?.contentBlocks).toEqual([
    { type: "context_status", status: { ...status, tokens: 91000 } },
    { type: "text", text: "hello world" },
  ]);
});

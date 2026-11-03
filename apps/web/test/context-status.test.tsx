import "@testing-library/jest-dom/vitest";
import type { ContextStatus } from "@loomic/shared";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

it("keeps an empty ring visible before the first measurement", async () => {
  const user = userEvent.setup();
  render(<ContextRing />);
  const trigger = screen.getByRole("button", { name: "上下文用量：暂无统计" });
  expect(trigger).toBeVisible();
  expect(trigger).not.toHaveAccessibleName(/0%/);
  await user.click(trigger);
  expect(screen.getByRole("dialog", { name: "上下文用量" })).toBeVisible();
  expect(screen.getByText(/发送消息后自动更新/)).toBeVisible();
});

it("shows context pressure separately from last-request usage and dismisses accessibly", async () => {
  const user = userEvent.setup();
  render(
    <>
      <ContextRing
        status={{
          ...status,
          lastProviderUsage: {
            inputTokens: 88000,
            outputTokens: 500,
            totalTokens: 88500,
          },
        }}
      />
      <button type="button">Outside</button>
    </>,
  );
  const trigger = screen.getByRole("button", { name: /90,000 tokens，45%/ });
  trigger.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByText("45% 已用")).toBeVisible();
  expect(screen.getByText("约 90,000 tokens")).toBeVisible();
  expect(screen.getByText("200,000")).toBeVisible();
  expect(screen.getByText("实测校正的估算")).toBeVisible();
  expect(screen.getByText("输入 88,000")).toBeVisible();
  expect(screen.getByText("输出 500")).toBeVisible();
  expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
    /不含当前草稿/,
  );
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "Outside" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("shows token counts without inventing a percentage for unknown capacity", async () => {
  const user = userEvent.setup();
  const { capacity: _capacity, ...unknown } = status;
  render(
    <ContextRing
      status={{ ...unknown, source: "estimate", capacitySource: "unknown" }}
    />,
  );
  const trigger = screen.getByRole("button", { name: /模型容量未知/ });
  expect(trigger).not.toHaveAccessibleName(/%/);
  await user.click(trigger);
  expect(screen.getByText("容量未知")).toBeVisible();
  expect(screen.getByText("约 90,000 tokens")).toBeVisible();
  expect(screen.getByText("本地估算")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "关闭上下文用量" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it.each([0, 240000])("shows %s tokens with a bounded ring", async (tokens) => {
  const user = userEvent.setup();
  render(<ContextRing status={{ ...status, tokens }} />);
  await user.click(screen.getByRole("button", { name: /上下文用量/ }));
  expect(screen.getByText(`${tokens === 0 ? 0 : 120}% 已用`)).toBeVisible();
  const arc = screen
    .getByRole("button", { name: /上下文用量：/ })
    .querySelector("[stroke-dasharray]");
  expect(arc).toHaveAttribute(
    "stroke-dasharray",
    `${tokens === 0 ? 0 : 100} 100`,
  );
});

it("closes stale details when the route measurement becomes unavailable", async () => {
  const user = userEvent.setup();
  const view = render(<ContextRing status={status} />);
  await user.click(screen.getByRole("button", { name: /45%/ }));
  expect(screen.getByRole("dialog")).toBeVisible();
  view.rerender(<ContextRing />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: /暂无统计/ })).toBeVisible();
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

import type { StreamEvent } from "@loomic/shared";
import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatInputHandle } from "../src/components/chat-input";
import { useChatSidebarSend } from "../src/hooks/use-chat-sidebar-send";
import { useMessageQueue } from "../src/hooks/use-message-queue";
import type { WebSocketHandle } from "../src/hooks/use-websocket";

const { saveMessage } = vi.hoisted(() => ({ saveMessage: vi.fn() }));
vi.mock("../src/lib/server-api", () => ({ saveMessage }));

function setup() {
  const listeners = new Set<(event: StreamEvent) => void>();
  let run = 0;
  const ws: WebSocketHandle = {
    connected: true,
    startRun: vi.fn((_payload, ack) =>
      ack?.({
        type: "command.ack",
        action: "agent.run",
        payload: { runId: `run-${++run}` },
      }),
    ),
    onEvent: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    cancelRun: vi.fn(),
    registerRPC: vi.fn(() => () => {}),
    resumeCanvas: vi.fn(),
  };
  const clearInput = vi.fn();
  const clearAttachments = vi.fn();
  const result = renderHook(
    () => {
      const queue = useMessageQueue();
      const [streaming, setStreaming] = useState(true);
      const send = useChatSidebarSend({
        messageQueue: queue,
        streaming,
        setStreaming,
        ws,
        accessTokenRef: { current: "token" },
        activeSessionIdRef: { current: "session" },
        activeImageGenerationPreferenceRef: { current: undefined },
        activeVideoGenerationPreferenceRef: { current: undefined },
        agentModelRef: { current: null },
        canvasId: "canvas",
        chatInputRef: {
          current: { clearInput } as unknown as ChatInputHandle,
        },
        clearComposerAttachments: clearAttachments,
        applyStreamEvent: vi.fn(),
        autoTitleSession: vi.fn(),
        showToast: vi.fn(),
        updateSessionMessages: vi.fn(),
      });
      return { queue, streaming, setStreaming, send };
    },
    { wrapper: StrictMode },
  );
  const finish = async (
    type: "run.completed" | "run.canceled" = "run.completed",
  ) => {
    await act(async () => {
      for (const listener of listeners)
        listener({
          type,
          runId: `run-${run}`,
          timestamp: new Date().toISOString(),
        });
    });
  };
  return { ...result, ws, finish, clearInput, clearAttachments };
}

const draft = (text: string) => ({
  text,
  contentBlocks: [{ type: "text" as const, text }],
  attachments: [],
  mentions: [],
});
beforeEach(() => saveMessage.mockReset().mockResolvedValue(undefined));

describe("queued sending", () => {
  it("runs FIFO once per completion and preserves a newly typed draft", async () => {
    const { result, ws, finish, clearInput, clearAttachments } = setup();
    act(() => {
      result.current.queue.enqueue(draft("one"));
      result.current.queue.enqueue(draft("two"));
    });
    expect(ws.startRun).not.toHaveBeenCalled();
    act(() => result.current.setStreaming(false));
    await waitFor(() => expect(ws.startRun).toHaveBeenCalledTimes(1));
    expect(result.current.queue.queue[0]?.status).toBe("sending");
    expect(clearInput).not.toHaveBeenCalled();
    expect(clearAttachments).not.toHaveBeenCalled();
    await finish();
    await waitFor(() => expect(ws.startRun).toHaveBeenCalledTimes(2));
    expect(ws.startRun).toHaveBeenLastCalledWith(
      expect.objectContaining({ prompt: "two" }),
      expect.any(Function),
    );
    await finish();
    expect(result.current.queue.isEmpty).toBe(true);
    expect(result.current.streaming).toBe(false);
  });
  it("retains failed messages and pauses subsequent sends", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    saveMessage.mockRejectedValueOnce(new Error("offline"));
    const { result, ws } = setup();
    act(() => {
      result.current.queue.enqueue(draft("one"));
      result.current.queue.enqueue(draft("two"));
      result.current.setStreaming(false);
    });
    await waitFor(() =>
      expect(result.current.queue.queue[0]?.status).toBe("failed"),
    );
    expect(result.current.queue.length).toBe(2);
    expect(ws.startRun).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

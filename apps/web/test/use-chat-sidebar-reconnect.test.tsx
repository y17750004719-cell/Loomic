import type { StreamEvent } from "@loomic/shared";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useChatSidebarReconnect } from "../src/hooks/use-chat-sidebar-reconnect";
import type { WebSocketHandle } from "../src/hooks/use-websocket";

afterEach(cleanup);

function setup(local = false) {
  const listeners = new Set<(event: StreamEvent) => void>();
  const onRunFailed = vi.fn();
  const setStreaming = vi.fn();
  const ws: WebSocketHandle = {
    connected: true,
    startRun: vi.fn(),
    cancelRun: vi.fn(),
    registerRPC: vi.fn(() => () => {}),
    resumeCanvas: vi.fn((_canvasId, ack) =>
      ack?.({
        type: "command.ack",
        action: "canvas.resume",
        payload: { activeRunId: "resumed" },
      }),
    ),
    onEvent: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const sessionRef = { current: "session" };
  const result = renderHook(
    ({ session }) => {
      sessionRef.current = session;
      useChatSidebarReconnect({
        ws,
        hasActiveSend: () => local,
        onRunFailed,
        activeSessionIdRef: sessionRef,
        applyStreamEvent: vi.fn(),
        canvasId: "canvas",
        initialPromptSent: { current: false },
        onCanvasSync: undefined,
        onImageGenerated: undefined,
        onVideoGenerated: undefined,
        onStreamEvent: undefined,
        reloadMessages: vi.fn().mockResolvedValue(undefined),
        sessionsLoading: false,
        setStreaming,
        updateSessionMessages: vi.fn(),
      });
    },
    { initialProps: { session: "session" } },
  );
  return { ...result, ws, listeners, onRunFailed, setStreaming };
}

it("reports resumed run failures before releasing streaming state", async () => {
  const { ws, listeners, onRunFailed, setStreaming } = setup();
  await waitFor(() => expect(ws.resumeCanvas).toHaveBeenCalled());
  act(() => {
    for (const listener of listeners)
      listener({
        type: "run.failed",
        runId: "resumed",
        timestamp: new Date().toISOString(),
        error: { code: "run_failed", message: "offline" },
      });
  });
  expect(onRunFailed).toHaveBeenCalledOnce();
  expect(setStreaming).toHaveBeenLastCalledWith(false);
  expect(listeners.size).toBe(0);
});

it("lets the existing local sender consume replay instead of duplicating its listener", async () => {
  const { ws, listeners } = setup(true);
  await waitFor(() => expect(ws.resumeCanvas).toHaveBeenCalled());
  expect(listeners.size).toBe(0);
});

it("removes a resumed listener when switching sessions", async () => {
  const { listeners, rerender } = setup();
  await waitFor(() => expect(listeners.size).toBe(1));
  rerender({ session: "other" });
  expect(listeners.size).toBe(0);
});

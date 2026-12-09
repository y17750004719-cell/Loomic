import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerBaseUrl: vi.fn(() => "http://localhost:3001"),
}));

vi.mock("../src/lib/env", () => ({
  getServerBaseUrl: mocks.getServerBaseUrl,
}));

import { useWebSocket } from "../src/hooks/use-websocket";

type FakeMessage = { data: string };

class FakeWebSocket {
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  readonly readyState = FakeWebSocket.OPEN;
  readonly sent: string[] = [];
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: FakeMessage) => void) | null = null;
  onopen: (() => void) | null = null;
  url: string;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(payload: string) {
    this.sent.push(payload);
  }

  close() {
    this.onclose?.({ code: 1000 });
  }

  receive(message: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

describe("useWebSocket", () => {
  afterEach(() => {
    cleanup();
    FakeWebSocket.instances = [];
    vi.useRealTimers();
  });

  it("connects, sends commands, dispatches events and resolves RPC requests", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const eventListener = vi.fn();
    const ackListener = vi.fn();
    const getToken = vi.fn(() => "token");
    const api = renderHook(() => useWebSocket(getToken));
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error("WebSocket was not created");

    await act(async () => {
      socket.onopen?.();
      await Promise.resolve();
    });
    expect(api.result.current.connected).toBe(true);
    expect(socket.url).toContain("token=token");

    const unsubscribeEvent = api.result.current.onEvent(eventListener);
    act(() => {
      api.result.current.startRun({ prompt: "hello" } as never, ackListener);
      api.result.current.cancelRun("run-1");
      api.result.current.resumeCanvas("canvas-1");
      socket.receive({
        event: {
          conversationId: "00000000-0000-0000-0000-000000000002",
          runId: "run-1",
          sessionId: "00000000-0000-0000-0000-000000000003",
          timestamp: "2026-10-18T00:00:00.000Z",
          type: "run.started",
        },
        type: "event",
      });
      socket.receive({
        action: "agent.run",
        ok: true,
        type: "command.ack",
      });
    });
    expect(eventListener).toHaveBeenCalledWith(
      expect.objectContaining({ runId: "run-1", type: "run.started" }),
    );
    expect(ackListener).toHaveBeenCalledWith(
      expect.objectContaining({ action: "agent.run", ok: true }),
    );
    expect(socket.sent.map((payload) => JSON.parse(payload).action)).toEqual([
      "agent.run",
      "agent.cancel",
      "canvas.resume",
    ]);

    const unregisterRpc = api.result.current.registerRPC(
      "echo",
      async (params) => ({ echoed: params.value }),
    );
    act(() => {
      socket.receive({
        id: "rpc-1",
        method: "echo",
        params: { value: 42 },
        type: "rpc.request",
      });
    });
    await waitFor(() =>
      expect(socket.sent.map((payload) => JSON.parse(payload))).toContainEqual({
        id: "rpc-1",
        result: { echoed: 42 },
        type: "rpc.response",
      }),
    );

    unregisterRpc();
    unsubscribeEvent();
    api.unmount();
    expect(socket.onclose).not.toBeNull();
  });

  it("matches run acknowledgements to their requests when they arrive out of order", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const api = renderHook(() => useWebSocket(() => "token"));
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error("WebSocket was not created");
    const first = vi.fn();
    const second = vi.fn();
    act(() => {
      socket.onopen?.();
      api.result.current.startRun({ prompt: "first" } as never, first);
      api.result.current.startRun({ prompt: "second" } as never, second);
      const [one, two] = socket.sent.map((raw) => JSON.parse(raw).requestId);
      expect(one).toEqual(expect.any(String));
      expect(two).not.toBe(one);
      socket.receive({
        type: "command.ack",
        action: "agent.run",
        payload: { requestId: two, code: "session_busy" },
      });
      socket.receive({
        type: "command.ack",
        action: "agent.run",
        payload: { requestId: one, runId: "accepted" },
      });
    });
    expect(first).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        payload: expect.objectContaining({ runId: "accepted" }),
      }),
    );
    expect(second).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        payload: expect.objectContaining({ code: "session_busy" }),
      }),
    );
  });

  it("resumes from the cursor applied to that session and resets it on a new generation", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const getToken = () => "token";
    const api = renderHook(() => useWebSocket(getToken));
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error("WebSocket was not created");
    const callback = vi.fn();
    act(() => {
      socket.onopen?.();
      api.result.current.recordSessionCursor?.(
        "canvas",
        "first",
        30,
        "old-generation",
      );
      api.result.current.recordSessionCursor?.(
        "canvas",
        "second",
        5,
        "old-generation",
      );
      api.result.current.resumeCanvas(
        "canvas",
        callback,
        "second",
        "awaited-run",
      );
    });
    const command = JSON.parse(socket.sent.at(-1) ?? "{}");
    expect(command.payload).toMatchObject({
      lastSeq: 5,
      generation: "old-generation",
      sessionId: "second",
      runId: "awaited-run",
      replayScope: "session",
    });
    act(() => {
      socket.receive({
        action: "canvas.resume",
        type: "command.ack",
        payload: { requestId: command.requestId, gap: "generation" },
      });
      api.result.current.resumeCanvas("canvas", callback, "second");
    });
    expect(JSON.parse(socket.sent.at(-1) ?? "{}").payload.lastSeq).toBe(0);
    expect(callback).toHaveBeenCalledOnce();
  });

  it("routes cancellation ACKs by run and resume ACKs in request order", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const api = renderHook(() => useWebSocket(() => "token"));
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error("WebSocket was not created");

    const cancelA = vi.fn();
    const cancelB = vi.fn();
    const resumeA = vi.fn();
    const resumeB = vi.fn();
    act(() => {
      api.result.current.cancelRun("a", cancelA);
      api.result.current.cancelRun("b", cancelB);
      api.result.current.resumeCanvas("canvas", resumeA, "a");
      api.result.current.resumeCanvas("canvas", resumeB, "b");
      socket.receive({
        type: "command.ack",
        action: "agent.cancel",
        payload: { runId: "b", found: false },
      });
      socket.receive({
        type: "command.ack",
        action: "canvas.resume",
        payload: { activeRunId: "a" },
      });
      socket.receive({
        type: "command.ack",
        action: "canvas.resume",
        payload: { activeRunId: "b" },
      });
    });
    expect(cancelA).not.toHaveBeenCalled();
    expect(cancelB).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ payload: { runId: "b", found: false } }),
    );
    expect(resumeA).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ payload: { activeRunId: "a" } }),
    );
    expect(resumeB).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ payload: { activeRunId: "b" } }),
    );
    expect(
      socket.sent
        .slice(2)
        .map((message) => JSON.parse(message).payload.sessionId),
    ).toEqual(["a", "b"]);
  });

  it("handles malformed messages, missing RPC handlers and reconnect cleanup", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const getToken = vi.fn(() => "token");
    const api = renderHook(() => useWebSocket(getToken));
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error("WebSocket was not created");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    act(() => {
      socket.onmessage?.({ data: "not-json" });
      socket.receive({ event: { type: "invalid" }, type: "event" });
      socket.receive({
        id: "rpc-missing",
        method: "missing",
        params: {},
        type: "rpc.request",
      });
      socket.receive({ action: "missing", type: "command.ack" });
      socket.onclose?.({ code: 4001 });
    });
    expect(warn).toHaveBeenCalled();
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      FakeWebSocket.instances
        .flatMap((instance) => instance.sent)
        .map((payload) => JSON.parse(payload)),
    ).toContainEqual({
      error: "No handler for method: missing",
      id: "rpc-missing",
      type: "rpc.response",
    });
    act(() => vi.advanceTimersByTime(1000));
    expect(FakeWebSocket.instances).toHaveLength(2);
    api.unmount();
  });

  it("waits for a token and drops commands while disconnected", () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const getToken = vi.fn(() => null);
    const api = renderHook(() => useWebSocket(getToken));
    expect(api.result.current.connected).toBe(false);
    expect(
      api.result.current.startRun({ prompt: "ignored" } as never),
    ).toBeUndefined();
    act(() => vi.advanceTimersByTime(500));
    expect(getToken).toHaveBeenCalledTimes(2);
    expect(FakeWebSocket.instances).toHaveLength(0);
    api.unmount();
  });

  it("uses an independent connection id per hook instance and keeps it on reconnect", () => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeWebSocket);
    sessionStorage.setItem("ws_connection_id", "stale-shared-id");
    const first = renderHook(() => useWebSocket(() => "token"));
    const firstSocket = FakeWebSocket.instances[0];
    if (!firstSocket) throw new Error("First WebSocket was not created");
    const second = renderHook(() => useWebSocket(() => "token"));
    const secondSocket = FakeWebSocket.instances[1];
    if (!secondSocket) throw new Error("Second WebSocket was not created");

    const connectionId = (url: string) =>
      new URL(url).searchParams.get("connectionId");
    expect(connectionId(firstSocket.url)).not.toBe("stale-shared-id");
    expect(connectionId(firstSocket.url)).not.toBe(
      connectionId(secondSocket.url),
    );

    act(() => firstSocket.onclose?.({ code: 1006 }));
    act(() => vi.advanceTimersByTime(1000));
    const reconnectedSocket = FakeWebSocket.instances[2];
    if (!reconnectedSocket)
      throw new Error("Reconnect WebSocket was not created");
    expect(connectionId(reconnectedSocket.url)).toBe(
      connectionId(firstSocket.url),
    );
    first.unmount();
    second.unmount();
  });
});

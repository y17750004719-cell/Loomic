import { describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";

import { ConnectionManager } from "./connection-manager.js";

function socket() {
  return {
    readyState: 1,
    send: vi.fn(),
  } as unknown as WebSocket & { send: ReturnType<typeof vi.fn> };
}

const event = {
  runId: "run-1",
  timestamp: "2026-10-18T00:00:00.000Z",
  type: "run.completed" as const,
};

describe("ConnectionManager", () => {
  it("indexes connections, switches canvases, and broadcasts events", () => {
    const manager = new ConnectionManager();
    const first = socket();
    const second = socket();
    manager.register("c1", "u1", first);
    manager.register("c2", "u1", second);
    manager.bindCanvas("c1", "canvas-1");
    manager.bindCanvas("c1", "canvas-2");
    manager.bindCanvas("c2", "canvas-2");

    manager.pushToCanvas("canvas-2", event);
    manager.pushToUser("u1", event);
    expect(first.send).toHaveBeenCalledTimes(2);
    expect(second.send).toHaveBeenCalledTimes(2);
    expect(manager.getEntry("c1")?.canvasId).toBe("canvas-2");
    expect(manager.sendTo("c1", { ok: true })).toBe(true);
    expect(manager.sendToUser("u1", { ok: true })).toBe(true);
    expect(manager.sendTo("missing", {})).toBe(false);
  });

  it("does not remove a replacement connection when the old socket closes", () => {
    const manager = new ConnectionManager();
    const oldSocket = socket();
    const newSocket = socket();
    manager.register("same-id", "u1", oldSocket);
    manager.bindCanvas("same-id", "old-canvas");
    manager.register("same-id", "u1", newSocket);

    expect(manager.remove("same-id", oldSocket)).toBe(false);
    expect(manager.get("same-id")).toBe(newSocket);
    expect(manager.getEntry("same-id")?.canvasId).toBeNull();
    expect(manager.remove("same-id", newSocket)).toBe(true);
    expect(manager.get("same-id")).toBeUndefined();
  });

  it("resolves and rejects RPCs and clears indexes on removal", async () => {
    const manager = new ConnectionManager();
    const ws = socket();
    manager.register("c1", "u1", ws);

    const result = manager.rpc("c1", "canvas.get", { id: "canvas-1" });
    const requestPayload = ws.send.mock.calls[0]?.[0];
    if (typeof requestPayload !== "string")
      throw new Error("RPC request missing");
    const request = JSON.parse(requestPayload);
    manager.handleRpcResponse("c1", {
      id: request.id,
      result: { ok: true },
      type: "rpc.response",
    });
    await expect(result).resolves.toEqual({ ok: true });

    const failed = manager.rpc("c1", "canvas.fail", {});
    const failedRequestPayload = ws.send.mock.calls[1]?.[0];
    if (typeof failedRequestPayload !== "string") {
      throw new Error("Failed RPC request missing");
    }
    const failedRequest = JSON.parse(failedRequestPayload);
    manager.handleRpcResponse("c1", {
      error: "nope",
      id: failedRequest.id,
      type: "rpc.response",
    });
    await expect(failed).rejects.toThrow("nope");

    await expect(manager.rpc("missing", "x", {}, 1)).rejects.toThrow(
      "Connection missing not available",
    );
    manager.remove("c1");
    expect(manager.get("c1")).toBeUndefined();
    const claim = manager.claimRun("canvas-1", "session-1");
    claim?.accept("run-1", 0);
    expect(manager.getActiveRun("canvas-1")?.runId).toBe("run-1");
    claim?.release();
    expect(manager.getActiveRun("canvas-1")).toBeNull();
    manager.dispose();
  });

  it("claims an entire thread and ignores stale releases", () => {
    const manager = new ConnectionManager();
    const first = manager.claimRun("canvas", "a", "thread-a");
    expect(first).not.toBeNull();
    expect(manager.claimRun("canvas", "a", "thread-a")).toBeNull();
    expect(
      manager.claimRun("other-canvas", "other-session", "thread-a"),
    ).toBeNull();
    expect(manager.getActiveRun("canvas", "a")).toBeNull();
    first?.accept("first", 1);
    const second = manager.claimRun("canvas", "b", "thread-b");
    second?.accept("second", 2);
    expect(manager.getActiveRun("canvas", "a")?.runId).toBe("first");
    expect(manager.getActiveRun("canvas")?.runId).toBe("second");
    first?.release();
    const replacement = manager.claimRun("canvas", "a", "thread-a");
    replacement?.accept("replacement", 3);
    first?.release();
    second?.release();
    expect(manager.getActiveRun("canvas", "a")?.runId).toBe("replacement");
    expect(manager.getActiveRun("canvas", "b")).toBeNull();
  });
});

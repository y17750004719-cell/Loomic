import { beforeEach, describe, expect, it, vi } from "vitest";

import { CanvasEventBuffer } from "./event-buffer.js";

const event = {
  runId: "run-1",
  timestamp: "2026-10-18T00:00:00.000Z",
  type: "run.completed" as const,
};

describe("CanvasEventBuffer", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("keeps sequence order and applies the per-canvas ring limit", () => {
    const buffer = new CanvasEventBuffer({ maxPerCanvas: 2 });
    buffer.push("canvas-1", event);
    buffer.push("canvas-1", { ...event, runId: "run-2" });
    buffer.push("canvas-1", { ...event, runId: "run-3" });

    expect(buffer.getLatestSeq("canvas-1")).toBe(3);
    expect(buffer.getAfter("canvas-1", 1).map((item) => item.seq)).toEqual([
      2, 3,
    ]);
    expect(buffer.getAfter("missing")).toEqual([]);
  });

  it("drops malformed events and expires idle canvases", () => {
    const buffer = new CanvasEventBuffer({ ttlMs: 10 });
    buffer.push("canvas-1", { type: "invalid" } as never);
    expect(buffer.getLatestSeq("canvas-1")).toBe(0);

    buffer.push("canvas-1", event);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11);
    buffer.cleanup();
    expect(buffer.getLatestSeq("canvas-1")).toBe(0);

    buffer.dispose();
    expect(buffer.getAfter("canvas-1")).toEqual([]);
  });
});

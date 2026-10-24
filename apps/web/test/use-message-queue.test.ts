import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  MAX_QUEUE_SIZE,
  useMessageQueue,
} from "../src/hooks/use-message-queue";

const draft = (text: string) => ({
  text,
  contentBlocks: [{ type: "text" as const, text }],
  attachments: [],
  mentions: [],
});

describe("useMessageQueue", () => {
  it("reserves unique FIFO entries in a single batch and snapshots drafts", () => {
    const { result } = renderHook(useMessageQueue);
    const original = draft("first");
    let first = "";
    act(() => {
      first = result.current.enqueue(original);
      result.current.enqueue(draft("second"));
      const block = original.contentBlocks[0];
      if (block) block.text = "changed";
    });
    expect(result.current.queue.map((message) => message.text)).toEqual([
      "first",
      "second",
    ]);
    expect(result.current.queue[0]?.contentBlocks).toEqual(
      draft("first").contentBlocks,
    );
    expect(
      new Set(result.current.queue.map((message) => message.id)).size,
    ).toBe(2);
    act(() => result.current.updateStatus(first, "failed"));
    expect(result.current.queue[0]?.status).toBe("failed");
    act(() => {
      expect(result.current.dequeue()?.id).toBe(first);
    });
    act(() => result.current.remove(result.current.queue[0]?.id ?? "missing"));
    expect(result.current.isEmpty).toBe(true);
    act(() => {
      expect(result.current.dequeue()).toBeNull();
    });
  });

  it("enforces the limit during rapid submissions and clears the queue", () => {
    const { result } = renderHook(useMessageQueue);
    act(() => {
      for (let i = 0; i < MAX_QUEUE_SIZE; i++)
        result.current.enqueue(draft(`${i}`));
      expect(() => result.current.enqueue(draft("overflow"))).toThrow(
        "Queue is full (10 messages)",
      );
    });
    expect(result.current.length).toBe(10);
    act(() => result.current.clear());
    expect(result.current.length).toBe(0);
  });
  it("drops the old queue synchronously when session or canvas scope changes", () => {
    const { result, rerender } = renderHook(
      ({ scope }) => useMessageQueue(scope),
      { initialProps: { scope: "canvas:one" } },
    );
    act(() => result.current.enqueue(draft("old")));
    rerender({ scope: "canvas:two" });
    expect(result.current.isEmpty).toBe(true);
    act(() => result.current.enqueue(draft("new")));
    rerender({ scope: "another-canvas:two" });
    expect(result.current.isEmpty).toBe(true);
  });
});

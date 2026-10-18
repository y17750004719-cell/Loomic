import { describe, expect, it, vi } from "vitest";

import { createAgentPersistenceService } from "./index.js";

describe("agent persistence service", () => {
  it("returns null when checkpoint persistence is not configured", async () => {
    const service = createAgentPersistenceService({} as never);
    await expect(service.getPersistence()).resolves.toBeNull();
  });

  it("initializes once and shares the pending persistence promise", async () => {
    const checkpointer = { name: "checkpointer" } as never;
    const store = { name: "store" } as never;
    const createCheckpointer = vi.fn(async () => checkpointer);
    const createStore = vi.fn(async () => store);
    const service = createAgentPersistenceService(
      { supabaseDbUrl: "postgres://test" },
      { createCheckpointer, createStore },
    );
    const [first, second] = await Promise.all([
      service.getPersistence(),
      service.getPersistence(),
    ]);
    expect(first).toBe(second);
    expect(first).toEqual({ checkpointer, store });
    expect(createCheckpointer).toHaveBeenCalledTimes(1);
    expect(createStore).toHaveBeenCalledTimes(1);
  });

  it("allows retry after initialization failure", async () => {
    const createCheckpointer = vi
      .fn()
      .mockRejectedValueOnce(new Error("database unavailable"))
      .mockResolvedValue({} as never);
    const createStore = vi.fn(async () => ({}) as never);
    const service = createAgentPersistenceService(
      { supabaseDbUrl: "postgres://test" },
      { createCheckpointer, createStore },
    );
    await expect(service.getPersistence()).rejects.toThrow(
      "database unavailable",
    );
    await expect(service.getPersistence()).resolves.toEqual({
      checkpointer: {},
      store: {},
    });
  });
});

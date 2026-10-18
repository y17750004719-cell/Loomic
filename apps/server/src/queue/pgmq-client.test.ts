import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  end: vi.fn(async () => undefined),
  on: vi.fn(),
  query: vi.fn(),
}));

vi.mock("pg", () => ({
  default: {
    Pool: vi.fn(() => mocks),
  },
}));

import { createPgmqClient } from "./pgmq-client.js";

describe("pgmq client", () => {
  beforeEach(() => {
    mocks.query.mockReset();
    mocks.on.mockReset();
    mocks.end.mockClear();
  });

  it("maps queue operations to pgmq calls", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ send: 41 }] })
      .mockResolvedValueOnce({ rows: [{ msg_id: 1, message: { ok: true } }] })
      .mockResolvedValueOnce({ rows: [{ msg_id: 2, message: { ok: true } }] })
      .mockResolvedValueOnce({ rows: [{ delete: true }] })
      .mockResolvedValueOnce({ rows: [{ archive: false }] })
      .mockResolvedValueOnce({ rows: [] });
    const client = createPgmqClient("postgres://example");

    await expect(client.send("jobs", { id: "job-1" }, 3)).resolves.toBe(41);
    await expect(client.read("jobs", 30, 2)).resolves.toEqual([
      { message: { ok: true }, msg_id: 1 },
    ]);
    await expect(client.readWithPoll("jobs", 30, 2, 8, 250)).resolves.toEqual([
      { message: { ok: true }, msg_id: 2 },
    ]);
    await expect(client.deleteMsg("jobs", 1)).resolves.toBe(true);
    await expect(client.archive("jobs", 2)).resolves.toBe(false);
    await expect(client.setVt("jobs", 1, 60)).resolves.toBeUndefined();
    await expect(client.shutdown()).resolves.toBeUndefined();

    expect(mocks.on).toHaveBeenCalledWith("error", expect.any(Function));
    expect(mocks.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("pgmq.send"),
      ["jobs", JSON.stringify({ id: "job-1" }), 3],
    );
    expect(mocks.query).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining("pgmq.read_with_poll"),
      ["jobs", 30, 2, 8, 250],
    );
    expect(mocks.end).toHaveBeenCalledOnce();
  });

  it("uses defaults and returns false when queue operations do not match", async () => {
    mocks.query
      .mockResolvedValueOnce({ rows: [{ send: 1 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const client = createPgmqClient("postgres://example");

    await client.send("jobs", {});
    await expect(client.deleteMsg("jobs", 1)).resolves.toBe(false);
    await expect(client.archive("jobs", 1)).resolves.toBe(false);
    expect(mocks.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("pgmq.send"),
      ["jobs", "{}", 0],
    );
  });
});

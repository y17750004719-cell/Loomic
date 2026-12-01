import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";

const { spawn, writeFileSync } = vi.hoisted(() => ({
  spawn: vi.fn(),
  writeFileSync: vi.fn(),
}));
vi.mock("node:child_process", () => ({ spawn }));
vi.mock("node:fs", () => ({
  mkdirSync: vi.fn(),
  readFileSync: vi.fn(),
  unlinkSync: vi.fn(),
  writeFileSync,
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.resetModules();
});

it.each([undefined, "2", "3"])(
  "launches %s workers with portable environment variables and stops siblings on failure",
  async (count) => {
    const children: (EventEmitter & { kill: ReturnType<typeof vi.fn> })[] = [];
    spawn.mockImplementation(() => {
      const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
      children.push(child);
      return child;
    });
    const taskProcess = {
      ...process,
      argv: ["node", "dev-server.mjs", ...(count ? [count] : [])],
      on: vi.fn(),
      once: vi.fn(),
      exitCode: undefined,
    };
    vi.stubGlobal("process", taskProcess);
    const launcher = "../../../scripts/dev-server.mjs";
    const { main } = await import(launcher);
    main();
    const calls = spawn.mock.calls;
    expect(calls).toHaveLength(count ? Number(count) : 2);
    if (count) {
      expect(writeFileSync).not.toHaveBeenCalled();
      calls.forEach((args, i) => {
        expect(args[1]).toContain("src/worker.ts");
        expect(args[2].env.WORKER_ID).toBe(`w${i + 1}`);
      });
    } else {
      expect(calls[0]?.[1]).toContain("src/server.ts");
      expect(calls[1]?.[1]).toContain("src/worker.ts");
    }
    children[0]?.emit("exit", 1);
    expect(taskProcess.exitCode).toBe(1);
    for (const child of children)
      expect(child.kill).toHaveBeenCalledWith("SIGTERM");
  },
);

import { expect, it } from "vitest";
import { cachedAsset, loadAssets } from "../src/lib/asset-cache";
it("caps downloads at three, shares requests and caches successes without caching failures", async () => {
  let active = 0;
  let max = 0;
  let calls = 0;
  const load = async () => {
    calls++;
    active++;
    max = Math.max(max, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return "data:small";
  };
  await loadAssets(
    Array.from({ length: 12 }, (_, i) => i),
    async (i) => {
      await cachedAsset(`image-${i}`, load);
    },
  );
  expect(max).toBe(3);
  await Promise.all([cachedAsset("shared", load), cachedAsset("shared", load)]);
  expect(calls).toBe(13);
  await cachedAsset("shared", load);
  expect(calls).toBe(13);
  await expect(
    cachedAsset("failed", async () => {
      throw new Error("network");
    }),
  ).rejects.toThrow("network");
  expect(await cachedAsset("failed", load)).toBe("data:small");
});
it("aborts only when every consumer of a shared download cancels", async () => {
  const first = new AbortController();
  const second = new AbortController();
  let shared: AbortSignal | undefined;
  let complete: ((value: string) => void) | undefined;
  const load = (signal: AbortSignal) => {
    shared = signal;
    return new Promise<string>((resolve) => {
      complete = resolve;
    });
  };
  const a = cachedAsset("cancel-shared", load, first.signal);
  const b = cachedAsset("cancel-shared", load, second.signal);
  await Promise.resolve();
  first.abort();
  await expect(a).rejects.toMatchObject({ name: "AbortError" });
  expect(shared?.aborted).toBe(false);
  complete?.("data:success");
  expect(await b).toBe("data:success");
});

it("does not cache an abandoned download even when its loader ignores cancellation", async () => {
  const controller = new AbortController();
  let finish: ((value: string) => void) | undefined;
  let shared: AbortSignal | undefined;
  const result = cachedAsset(
    "abandoned",
    (signal) => {
      shared = signal;
      return new Promise<string>((resolve) => {
        finish = resolve;
      });
    },
    controller.signal,
  );
  await Promise.resolve();
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(shared?.aborted).toBe(true);
  finish?.("data:abandoned");
  await Promise.resolve();
  expect(await cachedAsset("abandoned", async () => "data:replacement")).toBe(
    "data:replacement",
  );
});

it("evicts the least recently used decoded image when the byte budget is exceeded", async () => {
  const value = "x".repeat(10 * 1024 * 1024);
  const load = async () => value;
  await cachedAsset("large-1", load);
  await cachedAsset("large-2", load);
  await cachedAsset("large-3", load);
  await cachedAsset("large-1", load);
  await cachedAsset("large-4", load);
  let reloaded = false;
  await cachedAsset("large-2", async () => {
    reloaded = true;
    return value;
  });
  expect(reloaded).toBe(true);
});

import { afterEach, expect, it, vi } from "vitest";
import { downloadRemoteImageSafely } from "../../../../apps/server/src/features/jobs/safe-image-download.js";
import {
  MidjourneyClient,
  buildMidjourneyEndpoint,
} from "../../../../apps/server/src/features/midjourney/client.js";
const connection = {
  connectionId: "test",
  providerId: "test",
  protocol: "midjourney-proxy",
  baseUrl: "https://proxy.example/mj-fast/mj/",
  apiKey: "secret-key",
  models: [],
  capabilities: [],
  enabled: true,
};
afterEach(() => vi.unstubAllGlobals());
it.each(["default", "fast", "relax", "turbo"])(
  "normalizes speed %s without duplicate mj paths",
  (speed) => {
    for (const base of [
      "https://proxy.example",
      "https://proxy.example/",
      "https://proxy.example/mj",
      "https://proxy.example/mj-fast/mj/",
    ])
      expect(buildMidjourneyEndpoint(base, speed, "submit/imagine")).toBe(
        `https://proxy.example${speed === "default" ? "" : `/mj-${speed}`}/mj/submit/imagine`,
      );
  },
);
it.each(["bearer", "mj-api-secret"] as const)(
  "protects %s authentication and forbids redirects",
  async (authMode) => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ code: 1, result: "task" })),
      );
    vi.stubGlobal("fetch", fetch);
    await new MidjourneyClient({
      ...connection,
      midjourneyConfig: { authMode, defaultSpeedMode: "fast" },
    }).submitImagine({ prompt: "a", base64Array: [], botType: "MID_JOURNEY" });
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      redirect: "error",
      headers: {
        [authMode === "bearer" ? "Authorization" : "mj-api-secret"]:
          authMode === "bearer" ? "Bearer secret-key" : "secret-key",
      },
    });
  },
);
it.each([undefined, null, { finalPrompt: "landscape" }])(
  "accepts valid submit metadata %s",
  async (properties) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ code: 22, result: "task", properties }),
          ),
        ),
    );
    await expect(
      new MidjourneyClient(connection).submitImagine({
        prompt: "landscape",
        base64Array: [],
        botType: "MID_JOURNEY",
      }),
    ).resolves.toEqual({ code: 22, result: "task", properties });
  },
);
it.each(["invalid", [], 42, false])(
  "rejects invalid submit metadata %j",
  async (properties) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ code: 22, result: "task", properties }),
          ),
        ),
    );
    await expect(
      new MidjourneyClient(connection).submitImagine({
        prompt: "landscape",
        base64Array: [],
        botType: "MID_JOURNEY",
      }),
    ).rejects.toMatchObject({ issues: [{ path: ["properties"] }] });
  },
);
it("redacts network errors and tests fallback", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("secret-key")));
  await expect(
    new MidjourneyClient(connection).testConnection(),
  ).rejects.toThrow("[redacted]");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response("", { status: 405 }))
    .mockResolvedValueOnce(new Response("{}"));
  vi.stubGlobal("fetch", fetch);
  await expect(
    new MidjourneyClient(connection).testConnection(),
  ).resolves.toEqual({ ok: true });
  expect(fetch.mock.calls[1]?.[0]).toContain("task/0000000000000000/fetch");
});
it.each([
  "http://169.254.169.254/latest/meta-data",
  "http://10.1.2.3/image",
  "http://127.0.0.1:3001/image",
  "http://[::1]/image",
])("blocks private result URL %s", async (url) => {
  await expect(
    downloadRemoteImageSafely(url, {
      maxBytes: 100,
      allowOrigin: "http://127.0.0.1:43302",
    }),
  ).rejects.toThrow("不可访问");
});

it("uses separated bounded timeouts for paid submits, reads and connection tests", async () => {
  const timeout = vi
    .spyOn(AbortSignal, "timeout")
    .mockImplementation(() => new AbortController().signal);
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request) => {
      const url = String(input);
      return Promise.resolve(
        Response.json(
          url.includes("/image-seed")
            ? { result: 123 }
            : url.includes("/fetch")
              ? { status: "IN_PROGRESS" }
              : url.includes("upload-discord-images")
                ? { code: 1, result: ["https://cdn.example/image.png"] }
                : { code: 1, result: "task" },
        ),
      );
    }),
  );
  const client = new MidjourneyClient(connection);
  await client.submitImagine({ prompt: "a", base64Array: [], botType: "MJ" });
  await client.submitAction({
    taskId: "task",
    customId: "U1",
    chooseSameChannel: true,
  });
  await client.submitModal({ taskId: "task", prompt: "a" });
  await client.uploadDiscordImages(["base64"]);
  await client.fetchTask("task");
  await client.fetchImageSeed("task");
  await client.testConnection();
  expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([
    120_000, 120_000, 120_000, 120_000, 25_000, 25_000, 10_000,
  ]);
  timeout.mockRestore();
});

it("accepts a null receipt description", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ code: 1, result: "task", description: null }),
      ),
  );
  await expect(
    new MidjourneyClient(connection).submitImagine({
      prompt: "a",
      base64Array: [],
      botType: "MJ",
    }),
  ).resolves.toMatchObject({ description: null });
});

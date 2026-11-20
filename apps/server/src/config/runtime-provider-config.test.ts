import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { structuredLogger } from "../utils/structured-logger.js";
import { createRuntimeProviderConfigStore } from "./runtime-provider-config.js";

describe("runtime provider config store", () => {
  let directory: string;

  afterEach(async () => {
    vi.restoreAllMocks();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it("warns and disables stored connections with unknown protocols", async () => {
    directory = await mkdtemp(join(tmpdir(), "loomic-unknown-protocol-"));
    const initial = createRuntimeProviderConfigStore(directory);
    await initial.initialize([
      {
        providerId: "image-fixture",
        connectionId: "image-fixture",
        protocol: "openai-image",
        baseUrl: "https://images.example.test",
        capabilities: ["image"],
        models: [],
        enabled: true,
      },
    ]);
    const configPath = join(directory, "provider_connections.json");
    const stored = JSON.parse(await readFile(configPath, "utf8")) as Array<
      Record<string, unknown>
    >;
    const connection = stored[0];
    if (!connection) throw new Error("Missing seeded provider connection.");
    connection.protocol = "missing-workflow-protocol";
    await writeFile(configPath, `${JSON.stringify(stored, null, 2)}\n`);

    const warn = vi
      .spyOn(structuredLogger, "warn")
      .mockImplementation(() => {});
    const restarted = createRuntimeProviderConfigStore(directory);
    await restarted.initialize([]);

    expect(
      restarted
        .getConnections()
        .find((item) => item.connectionId === "image-fixture"),
    ).toMatchObject({
      protocol: "missing-workflow-protocol",
      enabled: false,
    });
    const persisted = JSON.parse(await readFile(configPath, "utf8")) as Array<
      Record<string, unknown>
    >;
    expect(
      persisted.find((item) => item.connectionId === "image-fixture"),
    ).toMatchObject({ protocol: "missing-workflow-protocol", enabled: false });
    expect(warn).toHaveBeenCalledWith(
      "provider_connection_unknown_protocol_disabled",
      {
        connectionId: "image-fixture",
        providerId: "image-fixture",
        protocol: "missing-workflow-protocol",
      },
    );
    await expect(
      restarted.upsert([
        {
          providerId: "image-fixture",
          connectionId: "image-fixture",
          protocol: "missing-workflow-protocol",
          baseUrl: "https://images.example.test",
        },
      ]),
    ).rejects.toThrow("Invalid provider settings");
  });

  it("defaults plugins on and persists the master switch without rewriting connections or keys", async () => {
    directory = await mkdtemp(join(tmpdir(), "loomic-addon-settings-"));
    const store = createRuntimeProviderConfigStore(directory);
    await store.initialize([
      {
        providerId: "ZHENZHEN",
        connectionId: "z-video",
        protocol: "openai-video",
        baseUrl: "https://api.seedance.nz/v1",
        capabilities: ["video"],
        models: ["MiniMax-H3"],
        apiKey: "saved-private-key",
        enabled: true,
      },
    ]);
    const beforeConnections = await readFile(
      join(directory, "provider_connections.json"),
      "utf8",
    );
    const beforeKeys = await readFile(join(directory, ".env"), "utf8");
    expect(store.isAddonEnabled("zhenzhen")).toBe(true);
    expect(store.getActiveConnections()).toHaveLength(1);
    await store.setAddonEnabled("zhenzhen", false);
    expect(store.getActiveConnections()).toEqual([]);
    expect(store.getActiveConnections(true)).toMatchObject([
      { connectionId: "z-video", apiKey: "saved-private-key" },
    ]);
    const restarted = createRuntimeProviderConfigStore(directory);
    await restarted.initialize([]);
    expect(restarted.isAddonEnabled("zhenzhen")).toBe(false);
    expect(restarted.getActiveConnections()).toEqual([]);
    await restarted.setAddonEnabled("zhenzhen", true);
    await store.reload();
    expect(store.getActiveConnections()).toEqual(
      restarted.getActiveConnections(),
    );
    expect(store.getActiveConnections()).toHaveLength(1);
    expect(
      await readFile(join(directory, "provider_connections.json"), "utf8"),
    ).toBe(beforeConnections);
    expect(await readFile(join(directory, ".env"), "utf8")).toBe(beforeKeys);
    await expect(
      store.setAddonEnabled("missing-plugin", false),
    ).rejects.toThrow("Invalid add-on settings");
    await expect(
      store.setAddonEnabled("zhenzhen", "false" as never),
    ).rejects.toThrow("Invalid add-on settings");
  });

  it("migrates ZHENZHEN idempotently, preserves images and shares key rotation and clearing", async () => {
    directory = await mkdtemp(join(tmpdir(), "loomic-zhenzhen-migration-"));
    const store = createRuntimeProviderConfigStore(directory);
    const image = {
      providerId: "ZHENZHEN",
      connectionId: "z-image",
      protocol: "openai-image" as const,
      baseUrl: "https://api.seedance.nz/v1",
      capabilities: ["image" as const],
      models: ["zhenzhen-image-g-v2.6-flare"],
      apiKey: "original-key",
      enabled: true,
    };
    await store.initialize([image]);
    expect(
      store.getConnections().filter((c) => c.providerId === "ZHENZHEN"),
    ).toHaveLength(3);
    expect(store.getConnections()[0]).toEqual(image);
    expect(
      store
        .getConnections()
        .filter((c) => c.providerId === "ZHENZHEN")
        .slice(1),
    ).toMatchObject([
      {
        connectionId: "z-chat",
        protocol: "chat-completions",
        enabled: false,
        apiKey: "original-key",
      },
      {
        connectionId: "z-video",
        protocol: "openai-video",
        enabled: false,
        apiKey: "original-key",
      },
    ]);
    const before = await readFile(
      join(directory, "provider_connections.json"),
      "utf8",
    );
    const restarted = createRuntimeProviderConfigStore(directory);
    await restarted.initialize([]);
    expect(
      await readFile(join(directory, "provider_connections.json"), "utf8"),
    ).toBe(before);
    await restarted.upsert([
      {
        connectionId: "z-chat",
        baseUrl: image.baseUrl,
        models: ["zhenzhen/gk-4.6"],
        enabled: true,
        apiKey: "rotated-key",
      },
    ]);
    expect(
      (await restarted.reload())
        .filter((c) => c.providerId === "ZHENZHEN")
        .every((connection) => connection.apiKey === "rotated-key"),
    ).toBe(true);
    await restarted.upsert([
      { connectionId: "z-image", baseUrl: image.baseUrl, clearApiKey: true },
    ]);
    expect(
      (await restarted.reload())
        .filter((c) => c.providerId === "ZHENZHEN")
        .every((connection) => !connection.apiKey && !connection.enabled),
    ).toBe(true);
    expect(restarted.getConnections()[0]?.models).toEqual(image.models);
    expect(
      restarted.getConnections().find((c) => c.connectionId === "z-chat")
        ?.models,
    ).toEqual(["zhenzhen/gk-4.6"]);
    expect(
      await readFile(join(directory, "provider_connections.json"), "utf8"),
    ).not.toContain("rotated-key");
  });

  it("round-trips mixed models and API capabilities including video", async () => {
    directory = await mkdtemp(join(tmpdir(), "loomic-mixed-provider-"));
    const store = createRuntimeProviderConfigStore(directory);
    await store.initialize([]);
    await store.upsert([
      {
        providerId: "openai",
        connectionId: "openai-all",
        protocol: "chat-completions",
        baseUrl: "https://api.example.test/v1",
        apiKey: "mixed-secret",
        capabilities: ["chat", "image", "video"],
        models: ["gpt-4", "dall-e-3", "sora-2"],
        webToolsEnabled: true,
        modelContexts: {
          "gpt-4": { contextWindow: 256000, maxOutputTokens: 8192 },
        },
      },
    ]);
    const reloaded = await store.reload();
    expect(
      reloaded.find((connection) => connection.connectionId === "openai-all"),
    ).toMatchObject({
      protocol: "chat-completions",
      capabilities: ["chat", "image", "video"],
      models: ["gpt-4", "dall-e-3", "sora-2"],
      apiKey: "mixed-secret",
      enabled: true,
      webToolsEnabled: true,
      modelContexts: {
        "gpt-4": { contextWindow: 256000, maxOutputTokens: 8192 },
      },
    });
    expect(
      await readFile(join(directory, "provider_connections.json"), "utf8"),
    ).not.toContain("mixed-secret");
    await expect(
      store.upsert([
        {
          connectionId: "openai-all",
          baseUrl: "https://api.example.test/v1",
          capabilities: ["audio"] as never,
        },
      ]),
    ).rejects.toThrow("Invalid provider settings");
    await expect(
      store.update([
        {
          connectionId: "openai-all",
          baseUrl: "https://api.example.test/v1",
          modelContexts: { "gpt-4": { contextWindow: -1 } },
        },
      ]),
    ).rejects.toThrow("Invalid provider settings");
    await store.update([
      {
        connectionId: "openai-all",
        baseUrl: "https://api.example.test/v1",
        modelContexts: {},
      },
    ]);
    expect(
      (await store.reload()).find(
        (connection) => connection.connectionId === "openai-all",
      )?.modelContexts,
    ).toEqual({});
  });

  it("keeps API keys out of JSON and reloads them from a private env file", async () => {
    directory = await mkdtemp(join(tmpdir(), "loomic-provider-settings-"));
    const store = createRuntimeProviderConfigStore(directory);
    await store.initialize([
      {
        providerId: "change2pro",
        connectionId: "image-openai",
        protocol: "openai-image",
        apiKey: "initial-secret",
        baseUrl: "https://api.example.test/v1",
        capabilities: ["image"],
        models: ["gpt-image-test"],
        enabled: true,
      },
    ]);

    await store.update([
      {
        connectionId: "image-openai",
        baseUrl: "https://images.example.test/v1",
        apiKey: "rotated-secret",
      },
    ]);
    const json = await readFile(
      join(directory, "provider_connections.json"),
      "utf8",
    );
    const env = await readFile(join(directory, ".env"), "utf8");
    const permissions = await stat(join(directory, ".env"));
    const restartedStore = createRuntimeProviderConfigStore(directory);
    await restartedStore.initialize([]);

    expect(json).not.toContain("rotated-secret");
    expect(env).toContain("rotated-secret");
    expect(permissions.mode & 0o777).toBe(0o600);
    expect(restartedStore.getActiveConnections()).toMatchObject([
      {
        connectionId: "image-openai",
        apiKey: "rotated-secret",
        baseUrl: "https://images.example.test/v1",
      },
    ]);
  });

  it("keeps a web-tools-only connection available when chat is disabled", async () => {
    directory = await mkdtemp(join(tmpdir(), "loomic-web-tools-only-"));
    const store = createRuntimeProviderConfigStore(directory);
    await store.initialize([
      {
        providerId: "deepseek",
        connectionId: "deepseek-official",
        protocol: "responses",
        apiKey: "deepseek-secret",
        baseUrl: "https://api.deepseek.com",
        capabilities: ["chat"],
        models: [],
        enabled: false,
        webToolsEnabled: true,
      },
    ]);

    expect(store.getActiveConnections()).toMatchObject([
      {
        connectionId: "deepseek-official",
        enabled: false,
        webToolsEnabled: true,
        apiKey: "deepseek-secret",
      },
    ]);
  });

  it("upserts new connections and removes their key when deleted", async () => {
    directory = await mkdtemp(join(tmpdir(), "loomic-provider-settings-crud-"));
    const store = createRuntimeProviderConfigStore(directory);
    await store.initialize([]);

    await store.upsert([
      {
        providerId: "openai",
        connectionId: "image-backup",
        protocol: "openai-image",
        baseUrl: "https://api.openai.example/v1",
        capabilities: ["image"],
        models: ["dall-e-test"],
        enabled: true,
        apiKey: "openai-secret",
      },
    ]);
    expect(
      store
        .getConnections()
        .filter((connection) => connection.providerId !== "ZHENZHEN"),
    ).toMatchObject([{ providerId: "openai", connectionId: "image-backup" }]);

    await store.deleteConnection("image-backup");
    expect(await readFile(join(directory, ".env"), "utf8")).not.toContain(
      "openai-secret",
    );
    expect(
      store
        .getConnections()
        .filter((connection) => connection.providerId !== "ZHENZHEN"),
    ).toEqual([]);
  });
});

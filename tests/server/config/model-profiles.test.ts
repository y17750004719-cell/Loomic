import { afterEach, expect, it, vi } from "vitest";
import { contextBudget } from "../../../apps/server/src/agent/context-budget.js";
import { contextConfig } from "../../../apps/server/src/config/context-config.js";
import type { ProviderConnection } from "../../../apps/server/src/config/env.js";
import {
  MODEL_PROFILES,
  getModelProfile,
  resolveModelContext,
} from "../../../apps/server/src/config/model-profiles.js";

afterEach(() => vi.unstubAllEnvs());
it("uses exact official models and never guesses aliases or gateway capacities", () => {
  expect(Object.keys(MODEL_PROFILES).length).toBeGreaterThanOrEqual(10);
  expect(getModelProfile("gpt-4")).toMatchObject({ contextWindow: 8192 });
  expect(getModelProfile("gpt-4-mystery-preview")).toBeUndefined();
  expect(getModelProfile("toString")).toBeUndefined();
  expect(
    resolveModelContext("google:gemini-2.5-pro", { providerConnections: [] })
      .source,
  ).toBe("catalog");
  expect(
    resolveModelContext("gateway/responses:gpt-4o", { providerConnections: [] })
      .source,
  ).toBe("unknown");
});
it("keys overrides by exact connection even for identical model IDs", () => {
  const connection = (
    id: string,
    contextWindow: number,
  ): ProviderConnection => ({
    providerId: "gateway",
    connectionId: id,
    protocol: "responses",
    models: ["same"],
    enabled: true,
    baseUrl: "https://example.test",
    capabilities: ["chat"],
    modelContexts: { same: { contextWindow } },
  });
  const env = {
    providerConnections: [connection("one", 128000), connection("two", 256000)],
  };
  expect(
    resolveModelContext("gateway/one:same", env).profile.contextWindow,
  ).toBe(128000);
  expect(
    resolveModelContext("gateway/two:same", env).profile.contextWindow,
  ).toBe(256000);
});

it("uses plain SDK capacity data only for official models without catalog entries", () => {
  const env = { providerConnections: [] };
  const sdkProfile = { maxInputTokens: 64000, maxOutputTokens: 4000 };
  expect(resolveModelContext("google:uncatalogued", env, sdkProfile)).toEqual({
    route: "google:uncatalogued",
    profile: sdkProfile,
    source: "sdk",
  });
  expect(
    resolveModelContext("google:gemini-2.5-pro", env, sdkProfile).source,
  ).toBe("catalog");
  expect(
    resolveModelContext("gateway/responses:uncatalogued", env, sdkProfile),
  ).toMatchObject({ profile: {}, source: "unknown" });
});
it("scales known windows, reserves output and honors optional input ceilings", () => {
  const resolved = {
    route: "test",
    profile: { contextWindow: 128000, maxOutputTokens: 16000 },
    source: "configuration" as const,
  };
  expect(contextBudget(resolved)).toMatchObject({
    limit: 102400,
    outputReserve: 8192,
  });
  expect(
    contextBudget({ ...resolved, profile: { contextWindow: 1000000 } }).limit,
  ).toBe(204800);
  expect(
    contextBudget({
      ...resolved,
      profile: { contextWindow: 128000, maxInputTokens: 32000 },
    }).limit,
  ).toBeLessThan(32000);
  expect(contextBudget({ ...resolved, profile: {} }).limit).toBe(204800);
  expect(() =>
    contextBudget({
      ...resolved,
      profile: { contextWindow: 128000, maxInputTokens: 1000 },
    }),
  ).toThrow();
  expect(
    contextConfig({ LOOMIC_UNKNOWN_CONTEXT_LIMIT: "60000" })
      .unknownCapacityLimit,
  ).toBe(60000);
});

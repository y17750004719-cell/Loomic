import { describe, expect, it } from "vitest";
import {
  normalizeProviderEnvKey,
  validateCustomProviderId,
} from "./provider-id.js";

describe("custom provider IDs", () => {
  it.each(["change2pro", "OpenRouter", "C2P", "my-relay_1", "openai"])(
    "accepts and preserves %s",
    (id) => expect(validateCustomProviderId(id)).toBeNull(),
  );

  it.each([
    "",
    "中继",
    "bad.id",
    "a/b",
    "a:b",
    "-foo",
    "foo_",
    "foo--bar",
    "x".repeat(65),
  ])("rejects invalid ID %j", (id) =>
    expect(validateCustomProviderId(id)).not.toBeNull(),
  );

  it.each([
    "deepseek",
    "DeepSeek",
    "google-vertex",
    "replicate",
    "metaso",
    "volces",
    "builtin",
    "custom",
    "conn-1234",
    "CONN_test",
  ])("rejects reserved ID %s", (id) =>
    expect(validateCustomProviderId(id)).not.toBeNull(),
  );

  it("allows a pre-existing legacy conn provider but rejects new ones", () => {
    expect(validateCustomProviderId("conn-1234")).not.toBeNull();
    expect(validateCustomProviderId("conn-1234", [], true)).toBeNull();
  });

  it("leaves plugin provider IDs to the dynamic reserved list", () => {
    expect(validateCustomProviderId("runninghub")).toBeNull();
    expect(validateCustomProviderId("ZHENZHEN")).toBeNull();
    expect(
      validateCustomProviderId("runninghub", ["RunningHub"]),
    ).not.toBeNull();
    expect(validateCustomProviderId("zhenzhen", ["ZHENZHEN"])).not.toBeNull();
  });

  it("normalizes IDs exactly like provider credential environment keys", () => {
    expect(normalizeProviderEnvKey("OpenRouter")).toBe("OPENROUTER");
    expect(normalizeProviderEnvKey("my-relay")).toBe(
      normalizeProviderEnvKey("my_relay"),
    );
  });
});

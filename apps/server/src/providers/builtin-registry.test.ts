import { describe, expect, it } from "vitest";

import { getBuiltinProviders, isBuiltinProvider } from "./builtin-registry.js";

describe("builtin provider registry", () => {
  it("includes DeepSeek and leaves user-defined providers custom", () => {
    expect(getBuiltinProviders()).toEqual([
      expect.objectContaining({
        providerId: "deepseek",
        displayName: "DeepSeek",
      }),
    ]);
    expect(isBuiltinProvider("deepseek")).toBe(true);
    expect(isBuiltinProvider("my-relay")).toBe(false);
  });
});

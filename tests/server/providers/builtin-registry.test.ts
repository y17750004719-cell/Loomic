import { describe, expect, it } from "vitest";

import {
  getBuiltinProviders,
  isBuiltinConnection,
  isBuiltinProvider,
} from "../../../apps/server/src/providers/builtin-registry.js";

describe("builtin provider registry", () => {
  it("includes DeepSeek and leaves user-defined providers custom", () => {
    expect(getBuiltinProviders()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: "deepseek",
          displayName: "DeepSeek",
        }),
        expect.objectContaining({
          providerId: "ZHENZHEN",
          displayName: "ZHENZHEN",
        }),
      ]),
    );
    expect(isBuiltinProvider("deepseek")).toBe(true);
    expect(isBuiltinProvider("my-relay")).toBe(false);
    expect(
      isBuiltinConnection({ providerId: "ZHENZHEN", connectionId: "z-image" }),
    ).toBe(true);
    expect(
      isBuiltinConnection({
        providerId: "ZHENZHEN",
        connectionId: "custom-relay",
      }),
    ).toBe(false);
    expect(
      isBuiltinConnection({
        providerId: "custom-relay",
        connectionId: "z-image",
      }),
    ).toBe(false);
  });
});

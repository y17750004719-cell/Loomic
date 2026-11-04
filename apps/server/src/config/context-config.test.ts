import { describe, expect, it } from "vitest";
import { contextConfig } from "./context-config.js";

describe("context configuration", () => {
  it("rejects invalid compaction environment values", () => {
    expect(contextConfig({})).toMatchObject({
      userContextLimit: 256000,
      compactThreshold: 0.8,
      autoCompactLimit: undefined,
      unknownCapacityLimit: undefined,
      retainedMessageBudget: 64000,
    });
    expect(() => contextConfig({ LOOMIC_AUTO_COMPACT_LIMIT: "-1" })).toThrow();
    expect(() => contextConfig({ LOOMIC_FALLBACK_BUFFER: "256000" })).toThrow();
    expect(() =>
      contextConfig({ LOOMIC_AUTO_COMPACT_LIMIT: "20000" }),
    ).toThrow();
  });

  it.each(["0", "-0.1", "1.1", "NaN", "Infinity", "nonsense"])(
    "rejects invalid threshold %s",
    (value) => {
      expect(() => contextConfig({ LOOMIC_COMPACT_THRESHOLD: value })).toThrow(
        /LOOMIC_COMPACT_THRESHOLD/,
      );
    },
  );

  it.each(["0", "-1", "1.5", "Infinity", "9007199254740992"])(
    "rejects invalid user window %s",
    (value) => {
      expect(() => contextConfig({ LOOMIC_USER_CONTEXT_LIMIT: value })).toThrow(
        /LOOMIC_USER_CONTEXT_LIMIT/,
      );
    },
  );

  it("accepts explicit local windows and fractional thresholds without activating blank legacy caps", () => {
    expect(
      contextConfig({
        LOOMIC_USER_CONTEXT_LIMIT: "128000",
        LOOMIC_COMPACT_THRESHOLD: "0.625",
        LOOMIC_AUTO_COMPACT_LIMIT: " ",
        LOOMIC_UNKNOWN_CONTEXT_LIMIT: "",
      }),
    ).toMatchObject({
      userContextLimit: 128000,
      compactThreshold: 0.625,
      autoCompactLimit: undefined,
      unknownCapacityLimit: undefined,
    });
    expect(
      contextConfig({ LOOMIC_COMPACT_THRESHOLD: "1" }).compactThreshold,
    ).toBe(1);
  });
});

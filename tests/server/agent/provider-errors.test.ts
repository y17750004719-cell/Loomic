import { expect, it } from "vitest";
import { ContextBudgetError } from "../../../apps/server/src/agent/context-budget.js";
import { isContextOverflow } from "../../../apps/server/src/agent/provider-errors.js";

it("retries only canonical context overflows, following wrapped causes", () => {
  expect(
    isContextOverflow({ cause: { code: "context_length_exceeded" } }),
  ).toBe(true);
  expect(isContextOverflow(new Error("maximum context length exceeded"))).toBe(
    true,
  );
  expect(isContextOverflow(new Error("HTTP 429 rate limit"))).toBe(false);
  expect(isContextOverflow(new Error("HTTP 401 token expired"))).toBe(false);
  const cycle: { cause?: unknown } = {};
  cycle.cause = cycle;
  expect(isContextOverflow(cycle)).toBe(false);
});

it("does not retry a local budget failure even if it wraps a provider overflow", () => {
  const error = new ContextBudgetError("maximum context length exceeded");
  error.cause = { code: "context_length_exceeded" };
  expect(isContextOverflow(error)).toBe(false);
  expect(isContextOverflow({ error: { name: "ContextOverflowError" } })).toBe(
    true,
  );
});

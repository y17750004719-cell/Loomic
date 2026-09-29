// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { useAgentModel } from "../src/hooks/use-agent-model";

describe("useAgentModel", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("ignores a stored generic OpenAI route after the route is retired", () => {
    localStorage.setItem(
      "loomic:agent-model",
      JSON.stringify({ model: "gpt-4.1", providerId: "openai" }),
    );

    const { result } = renderHook(() => useAgentModel());

    expect(result.current.model).toBeNull();
  });

  it("preserves connection metadata for an active model", () => {
    const { result } = renderHook(() => useAgentModel());

    act(() => {
      result.current.setModel({
        providerId: "change2pro",
        connectionId: "chat-responses",
        protocol: "responses",
        model: "gpt-6-sol",
      });
    });

    expect(result.current.model).toBe("change2pro/responses:gpt-6-sol");
  });

  it("migrates the legacy default model in localStorage", () => {
    localStorage.setItem(
      "loomic:agent-model",
      JSON.stringify({
        providerId: "change2pro",
        connectionId: "chat-responses",
        protocol: "responses",
        model: "gpt-6-astra",
      }),
    );

    const { result } = renderHook(() => useAgentModel());

    expect(result.current.model).toBe("change2pro/responses:gpt-6-sol");
  });
});

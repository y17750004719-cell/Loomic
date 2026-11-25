// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  normalizeAgentModelValue,
  useAgentModel,
} from "../src/hooks/use-agent-model";

const fetchModels = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/server-api", () => ({ fetchModels }));

describe("useAgentModel", () => {
  beforeEach(() => {
    localStorage.clear();
    fetchModels.mockReset().mockResolvedValue({ models: [] });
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

  it("keeps a custom OpenAI provider selection when it has a connection", () => {
    const selection = {
      providerId: "openai",
      connectionId: "conn-custom",
      protocol: "responses",
      model: "gpt-4.1",
    };
    expect(normalizeAgentModelValue(JSON.stringify(selection))).toBe(
      "openai/conn-custom:gpt-4.1",
    );
  });

  it("retires the legacy OpenAI selection without a connection", () => {
    expect(
      normalizeAgentModelValue(
        JSON.stringify({ providerId: "openai", model: "gpt-4.1" }),
      ),
    ).toBeNull();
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

  it("does not clear a newer selection on a late catalog response", async () => {
    type Catalog = { models: Array<{ id: string }> };
    let resolveRequest!: (value: Catalog) => void;
    fetchModels.mockReturnValueOnce(
      new Promise<Catalog>((resolve) => {
        resolveRequest = resolve;
      }),
    );
    localStorage.setItem(
      "loomic:agent-model",
      "change2pro/responses:gpt-6.1-sol",
    );
    const { result } = renderHook(() => useAgentModel());
    act(() => result.current.setModel("relay/current:gpt-6.1-sol"));
    await act(async () =>
      resolveRequest({ models: [{ id: "relay/other:gpt-6.1-sol" }] }),
    );
    expect(result.current.model).toBe("relay/current:gpt-6.1-sol");
    expect(result.current.activeModel).toBeNull();
    expect(localStorage.getItem("loomic:agent-model")).toContain("current");
  });

  it("preserves custom connection IDs when selecting and restoring models", () => {
    const selection = {
      providerId: "beeapi",
      connectionId: "deepseek",
      protocol: "responses",
      model: "deepseek-v4.1-flash",
    };
    const { result } = renderHook(() => useAgentModel());
    act(() => result.current.setModel(selection));
    expect(result.current.model).toBe("beeapi/deepseek:deepseek-v4.1-flash");
    expect(normalizeAgentModelValue(JSON.stringify(selection))).toBe(
      "beeapi/deepseek:deepseek-v4.1-flash",
    );
    expect(
      normalizeAgentModelValue("beeapi/deepseek:deepseek-v4.1-flash"),
    ).toBe("beeapi/deepseek:deepseek-v4.1-flash");
  });
});

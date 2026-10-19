import { afterEach, describe, expect, it, vi } from "vitest";

import { createChange2ProBalanceService } from "./change2pro-balance.js";

describe("change2pro balance service", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    "https://api.test",
    "https://api.test/v1",
    "https://api.test/v1beta/",
  ])(
    "resolves the balance endpoint from %s without duplicating API versions",
    async (baseUrl) => {
      const fetch = vi.fn().mockResolvedValue(new Response('{"balance":0}'));
      vi.stubGlobal("fetch", fetch);
      const service = createChange2ProBalanceService({
        providerConnections: [
          {
            providerId: "change2pro",
            connectionId: "chat",
            protocol: "responses",
            baseUrl,
            apiKey: "test-key",
            capabilities: ["chat"],
            models: ["test"],
            enabled: true,
          },
        ],
      });
      await expect(service.getBalance()).resolves.toBe(0);
      expect(fetch).toHaveBeenCalledWith(
        "https://api.test/v1/balance",
        expect.any(Object),
      );
    },
  );

  it("normalizes the provider's nested balance response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: { credits: 123.5 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const service = createChange2ProBalanceService({
      change2proBalanceUrl: "https://balance.test",
      providerConnections: [
        {
          providerId: "change2pro",
          connectionId: "chat-responses",
          protocol: "responses",
          apiKey: "secret",
          baseUrl: "https://api.test",
          capabilities: ["chat"],
          models: ["model"],
          enabled: true,
        },
      ],
    });

    await expect(service.getBalance()).resolves.toBe(123.5);
  });
});

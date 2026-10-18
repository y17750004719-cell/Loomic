import { afterEach, describe, expect, it, vi } from "vitest";

import {
  LemonSqueezyError,
  createLemonSqueezyClient,
} from "./lemon-squeezy-client.js";

const subscription = {
  attributes: {
    cancelled: false,
    customer_id: 1,
    ends_at: null,
    order_id: 2,
    renews_at: "2026-11-01T00:00:00Z",
    status: "active",
    store_id: 3,
    urls: {
      customer_portal: "https://portal.example",
      update_payment_method: "https://payment.example",
    },
    variant_id: 4,
  },
  id: "sub-1",
  type: "subscriptions",
};

describe("Lemon Squeezy client", () => {
  afterEach(() => vi.restoreAllMocks());

  it("builds checkout and subscription requests", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ data: { attributes: { url: "https://checkout" } } }),
          { status: 200 },
        ),
      )
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ data: subscription }), { status: 200 }),
      );
    const client = createLemonSqueezyClient({
      apiKey: "secret",
      storeId: "store-1",
    });

    await expect(
      client.createCheckout("variant-1", "workspace-1", "https://return"),
    ).resolves.toEqual({ checkoutUrl: "https://checkout" });
    await expect(client.getSubscription("sub-1")).resolves.toEqual(
      subscription,
    );
    await expect(
      client.updateSubscription("sub-1", { variant_id: 5 }),
    ).resolves.toEqual(subscription);
    await expect(client.cancelSubscription("sub-1")).resolves.toEqual(
      subscription,
    );

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const [checkoutUrl, checkoutInit] = fetchMock.mock.calls[0] ?? [];
    expect(checkoutUrl).toBe("https://api.lemonsqueezy.com/v1/checkouts");
    expect(checkoutInit).toMatchObject({
      headers: {
        Accept: "application/vnd.api+json",
        Authorization: "Bearer secret",
        "Content-Type": "application/vnd.api+json",
      },
      method: "POST",
    });
    expect(JSON.parse(String(checkoutInit?.body))).toMatchObject({
      data: {
        attributes: {
          checkout_data: { custom: { workspace_id: "workspace-1" } },
          product_options: { redirect_url: "https://return" },
        },
        relationships: {
          store: { data: { id: "store-1" } },
          variant: { data: { id: "variant-1" } },
        },
      },
    });
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: "GET" });
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: "PATCH" });
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({ method: "DELETE" });
  });

  it("normalizes API errors into LemonSqueezyError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ errors: [{ detail: "Invalid variant" }] }),
        { status: 422, statusText: "Unprocessable Entity" },
      ),
    );
    const client = createLemonSqueezyClient({
      apiKey: "secret",
      storeId: "store-1",
    });

    const error = await client
      .getSubscription("missing")
      .catch((value) => value);
    expect(error).toBeInstanceOf(LemonSqueezyError);
    expect(error).toMatchObject({
      apiErrors: [{ detail: "Invalid variant" }],
      statusCode: 422,
    });
    expect((error as Error).message).toContain("422");
  });
});

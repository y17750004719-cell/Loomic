import { describe, expect, it, vi } from "vitest";

import { buildVariantMap, createPaymentService } from "./payment-service.js";

describe("payment credit grants", () => {
  it("uses the webhook idempotency key in the atomic credit grant", async () => {
    const subscriptionQuery = Promise.resolve({ error: null });
    Object.assign(subscriptionQuery, {
      select: vi.fn(() => subscriptionQuery),
      eq: vi.fn(() => subscriptionQuery),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { plan: "pro", current_period_end: null },
        error: null,
      }),
      update: vi.fn(() => subscriptionQuery),
    });
    const rpc = vi.fn().mockResolvedValue({ data: 5000, error: null });
    const admin = {
      from: vi.fn(() => subscriptionQuery),
      rpc,
    };
    const service = createPaymentService({
      lemonSqueezy: {} as never,
      getAdminClient: () => admin as never,
      variantMap: {},
      webOrigin: "https://loomic.test",
    });

    await service.handleWebhookEvent(
      "subscription_payment_success",
      {
        meta: {
          event_name: "subscription_payment_success",
          custom_data: { workspace_id: "workspace-1" },
        },
        data: {
          id: "subscription-1",
          type: "subscriptions",
          attributes: {
            store_id: 1,
            customer_id: 2,
            order_id: 3,
            variant_id: 4,
            status: "active",
            renews_at: null,
            ends_at: null,
          },
        },
      },
      "webhook-hash-1",
    );

    expect(rpc).toHaveBeenCalledWith(
      "grant_subscription_credits",
      expect.objectContaining({
        p_workspace_id: "workspace-1",
        p_plan: "pro",
        p_credits: 5000,
        p_idempotency_key: "webhook-hash-1",
      }),
    );
  });
});

function query(result: unknown) {
  const q = Promise.resolve(result) as Promise<unknown> &
    Record<string, unknown>;
  for (const method of ["select", "update", "eq", "maybeSingle"]) {
    q[method] = vi.fn(() => q);
  }
  return q;
}

function payload(workspaceId?: string) {
  return {
    meta: {
      event_name: "subscription_updated",
      ...(workspaceId ? { custom_data: { workspace_id: workspaceId } } : {}),
    },
    data: {
      id: "sub-1",
      type: "subscriptions",
      attributes: {
        store_id: 1,
        customer_id: 2,
        order_id: 3,
        variant_id: 101,
        status: "active",
        renews_at: "2026-11-01T00:00:00.000Z",
        ends_at: "2026-12-01T00:00:00.000Z",
        cancelled: false,
      },
    },
  } as never;
}

describe("payment lifecycle", () => {
  it("builds variants and creates checkout URLs", async () => {
    expect(
      buildVariantMap({
        lemonSqueezyVariantStarterMonthly: "11",
        lemonSqueezyVariantProYearly: "22",
      }),
    ).toEqual({ starter_monthly: "11", pro_yearly: "22" });

    const createCheckout = vi
      .fn()
      .mockResolvedValue({ checkoutUrl: "https://checkout.test" });
    const service = createPaymentService({
      lemonSqueezy: { createCheckout } as never,
      getAdminClient: () => ({}) as never,
      variantMap: { pro_monthly: "101" },
      webOrigin: "https://loomic.test",
    });

    await expect(
      service.createCheckout("workspace-1", "pro", "monthly"),
    ).resolves.toEqual({ checkoutUrl: "https://checkout.test" });
    expect(createCheckout).toHaveBeenCalledWith(
      "101",
      "workspace-1",
      "https://loomic.test/settings?checkout=success",
    );
    await expect(
      service.createCheckout("workspace-1", "ultra", "monthly"),
    ).rejects.toMatchObject({ code: "variant_not_found", statusCode: 400 });
  });

  it("handles subscription lifecycle events and account actions", async () => {
    const subscriptionRow = query({
      data: {
        plan: "pro",
        billing_period: "monthly",
        lemon_squeezy_subscription_id: "sub-1",
        current_period_end: "2026-11-01T00:00:00.000Z",
        canceled_at: null,
      },
      error: null,
    });
    const updateRow = query({ data: null, error: null });
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const from = vi
      .fn()
      .mockReturnValueOnce(updateRow)
      .mockReturnValueOnce(updateRow)
      .mockReturnValueOnce(updateRow)
      .mockReturnValueOnce(updateRow)
      .mockReturnValueOnce(subscriptionRow)
      .mockReturnValueOnce(subscriptionRow)
      .mockReturnValueOnce(subscriptionRow);
    const createCheckout = vi.fn();
    const getSubscription = vi.fn().mockResolvedValue({
      attributes: { urls: { customer_portal: "https://portal.test" } },
    });
    const cancelSubscription = vi.fn().mockResolvedValue(undefined);
    const updateSubscription = vi.fn().mockResolvedValue(undefined);
    const service = createPaymentService({
      lemonSqueezy: {
        createCheckout,
        getSubscription,
        cancelSubscription,
        updateSubscription,
      } as never,
      getAdminClient: () => ({ from, rpc }) as never,
      variantMap: { pro_monthly: "101" },
      webOrigin: "https://loomic.test",
    });

    await service.handleWebhookEvent(
      "subscription_created",
      payload("workspace-1"),
      "key-created",
    );
    await service.handleWebhookEvent(
      "subscription_updated",
      payload("workspace-1"),
      "key-updated",
    );
    await service.handleWebhookEvent(
      "subscription_cancelled",
      payload("workspace-1"),
      "key-cancelled",
    );
    await service.handleWebhookEvent(
      "subscription_payment_failed",
      payload("workspace-1"),
      "key-failed",
    );
    await service.handleWebhookEvent(
      "subscription_expired",
      payload("workspace-1"),
      "key-expired",
    );
    await service.handleWebhookEvent(
      "unknown_event",
      payload("workspace-1"),
      "key-unknown",
    );

    await expect(
      service.getSubscriptionStatus("workspace-1"),
    ).resolves.toMatchObject({
      plan: "pro",
      customerPortalUrl: "https://portal.test",
    });
    await service.cancelSubscription("workspace-1");
    await service.changePlan("workspace-1", "pro", "monthly");
    expect(cancelSubscription).toHaveBeenCalledWith("sub-1");
    expect(updateSubscription).toHaveBeenCalledWith("sub-1", {
      variant_id: 101,
      invoice_immediately: true,
    });
    expect(rpc).toHaveBeenCalled();
  });

  it("rejects account actions without an active subscription", async () => {
    const empty = query({ data: null, error: null });
    const service = createPaymentService({
      lemonSqueezy: {} as never,
      getAdminClient: () =>
        ({ from: vi.fn(() => empty), rpc: vi.fn() }) as never,
      variantMap: {},
      webOrigin: "https://loomic.test",
    });

    await expect(service.cancelSubscription("missing")).rejects.toMatchObject({
      code: "subscription_not_found",
      statusCode: 404,
    });
    await expect(
      service.changePlan("missing", "pro", "monthly"),
    ).rejects.toMatchObject({
      code: "subscription_not_found",
      statusCode: 404,
    });
  });
});

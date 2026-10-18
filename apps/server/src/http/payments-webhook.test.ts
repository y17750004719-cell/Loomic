import crypto from "node:crypto";

import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";

import { registerPaymentWebhookRoute } from "./payments-webhook.js";

const secret = "webhook-secret";
const rawBody = JSON.stringify({
  meta: {
    event_name: "subscription_updated",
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
});

function signature(body: string) {
  return crypto.createHmac("sha256", secret).update(body).digest("hex");
}

function setup(handleWebhookEvent = vi.fn().mockResolvedValue(undefined)) {
  const events = new Map<
    string,
    { processed: boolean; processing: boolean; error_message?: string }
  >();
  const rpc = vi.fn(async (_name: string, args: { p_event_hash: string }) => {
    const row = events.get(args.p_event_hash);
    if (row?.processed) return { data: "processed", error: null };
    if (row && !row.processing) {
      row.processing = true;
      return { data: "claimed", error: null };
    }
    return { data: "busy", error: null };
  });
  const getAdminClient = vi.fn(
    () =>
      ({
        rpc,
        from: vi.fn(() => {
          let filter: unknown;
          let values: Record<string, unknown> | undefined;
          const query = {
            insert: async (row: Record<string, unknown>) => {
              const key = String(row.event_hash);
              if (events.has(key))
                return { error: { code: "23505", message: "duplicate" } };
              events.set(key, {
                processed: false,
                processing: typeof row.processing_at === "string",
              });
              return { error: null };
            },
            select: () => query,
            update: (next: Record<string, unknown>) => {
              values = next;
              return query;
            },
            eq: (_column: string, value: unknown) => {
              filter = value;
              return query;
            },
            maybeSingle: async () => ({
              data: events.get(String(filter)) ?? null,
              error: null,
            }),
            // biome-ignore lint/suspicious/noThenProperty: Supabase query builders are awaitable thenables.
            then: (
              resolve: (value: unknown) => unknown,
              reject: (reason: unknown) => unknown,
            ) =>
              Promise.resolve()
                .then(() => {
                  const row = events.get(String(filter));
                  if (row && values) {
                    Object.assign(row, values);
                    if (values.processing_at === null) row.processing = false;
                  }
                  return { error: null };
                })
                .then(resolve, reject),
          };
          return query;
        }),
      }) as never,
  );
  const app = Fastify();
  void registerPaymentWebhookRoute(app, {
    getAdminClient,
    paymentService: { handleWebhookEvent } as never,
    webhookSecret: secret,
  });
  return { app, getAdminClient, handleWebhookEvent, events };
}

describe("POST /api/payments/webhook", () => {
  it("rejects malformed and invalid signatures before processing", async () => {
    const { app, getAdminClient, handleWebhookEvent } = setup();
    await app.ready();
    try {
      const response = await app.inject({
        method: "POST",
        url: "/api/payments/webhook",
        payload: rawBody,
        headers: {
          "x-signature": "short",
          "content-type": "application/json",
        },
      });
      expect(response.statusCode).toBe(401);
      expect(getAdminClient).not.toHaveBeenCalled();
      expect(handleWebhookEvent).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it("deduplicates processed deliveries and retries failures", async () => {
    const handler = vi
      .fn()
      .mockRejectedValueOnce(new Error("temporary failure"))
      .mockResolvedValue(undefined);
    const { app, handleWebhookEvent, events } = setup(handler);
    await app.ready();
    const headers = {
      "x-signature": signature(rawBody),
      "content-type": "application/json",
    };
    const inject = () =>
      app.inject({
        method: "POST",
        url: "/api/payments/webhook",
        payload: rawBody,
        headers,
      });
    try {
      expect((await inject()).statusCode).toBe(500);
      expect((await inject()).statusCode).toBe(200);
      expect((await inject()).statusCode).toBe(200);
      expect(handler).toHaveBeenCalledTimes(2);
      expect([...events.values()][0]).toMatchObject({ processed: true });
    } finally {
      await app.close();
    }
  });

  it("does not process a concurrent duplicate while the first delivery is active", async () => {
    let finish!: () => void;
    const handler = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { app } = setup(handler);
    await app.ready();
    const headers = {
      "x-signature": signature(rawBody),
      "content-type": "application/json",
    };
    const inject = () =>
      app.inject({
        method: "POST",
        url: "/api/payments/webhook",
        payload: rawBody,
        headers,
      });
    try {
      const firstDelivery = inject();
      await vi.waitFor(() => expect(handler).toHaveBeenCalledOnce());
      expect((await inject()).statusCode).toBe(503);
      finish();
      expect((await firstDelivery).statusCode).toBe(200);
      expect(handler).toHaveBeenCalledOnce();
    } finally {
      await app.close();
    }
  });
});

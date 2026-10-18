// @credits-system — Lemon Squeezy webhook handler: subscription events, payment confirmation
import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";

import type {
  PaymentService,
  WebhookPayload,
} from "../features/payments/payment-service.js";
import type { AdminSupabaseClient } from "../supabase/admin.js";
import { dynamicFrom } from "../supabase/dynamic.js";
import { structuredLogger } from "../utils/structured-logger.js";

export async function registerPaymentWebhookRoute(
  app: FastifyInstance,
  options: {
    getAdminClient: () => AdminSupabaseClient;
    paymentService: PaymentService;
    webhookSecret: string;
  },
) {
  await app.register(async (webhookApp) => {
    webhookApp.removeContentTypeParser("application/json");
    webhookApp.addContentTypeParser(
      "application/json",
      { parseAs: "string" },
      (_request, body, done) => done(null, body),
    );

    webhookApp.post("/api/payments/webhook", async (request, reply) => {
      const rawBody = request.body;
      if (typeof rawBody !== "string") {
        return reply.code(400).send({ error: "Invalid request body" });
      }

      // ── 1. Verify webhook signature ──────────────────────────
      const signature = request.headers["x-signature"];
      if (typeof signature !== "string" || !/^[a-f\d]{64}$/i.test(signature)) {
        return reply.code(401).send({ error: "Missing X-Signature header" });
      }

      const expected = crypto
        .createHmac("sha256", options.webhookSecret)
        .update(rawBody)
        .digest("hex");

      if (
        !crypto.timingSafeEqual(
          Buffer.from(signature.toLowerCase(), "hex"),
          Buffer.from(expected, "hex"),
        )
      ) {
        return reply.code(401).send({ error: "Invalid webhook signature" });
      }

      // ── 2. Parse body ────────────────────────────────────────
      let payload: WebhookPayload;
      try {
        payload = JSON.parse(rawBody) as WebhookPayload;
      } catch {
        return reply.code(400).send({ error: "Invalid JSON body" });
      }

      const eventName = payload.meta?.event_name;
      if (
        typeof eventName !== "string" ||
        !eventName ||
        typeof payload.data?.id !== "string" ||
        !payload.data.attributes ||
        typeof payload.data.attributes !== "object"
      ) {
        return reply.code(400).send({ error: "Invalid webhook payload" });
      }

      const workspaceId = payload.meta?.custom_data?.workspace_id ?? null;

      // ── 3. Log to payment_events audit table ─────────────────
      // payment_events is newer than the generated Database type; keep this
      // dynamic query isolated at the migration boundary.
      const admin = options.getAdminClient();
      const eventId = crypto.createHash("sha256").update(rawBody).digest("hex");
      const lemonSqueezyEventId = payload.data.id;

      const { error: insertError } = await dynamicFrom(
        admin,
        "payment_events",
      ).insert({
        event_name: eventName,
        event_hash: eventId,
        processing_at: new Date().toISOString(),
        lemon_squeezy_event_id: lemonSqueezyEventId,
        workspace_id: workspaceId,
        payload: payload as unknown as Record<string, unknown>,
        processed: false,
      });

      if (insertError?.code === "23505") {
        const { data: claim, error: claimError } = await admin.rpc(
          "claim_payment_event",
          { p_event_hash: eventId },
        );
        if (claimError) {
          return reply
            .code(503)
            .send({ error: "Unable to claim webhook event" });
        }
        if (claim === "processed")
          return reply.code(200).send({ received: true });
        if (claim !== "claimed") {
          return reply
            .code(503)
            .send({ error: "Webhook event is already processing" });
        }
      } else if (insertError) {
        structuredLogger.error("payment_webhook_audit_insert_failed", {
          error: insertError.message,
        });
        return reply
          .code(503)
          .send({ error: "Unable to record webhook event" });
      }

      // ── 4. Process event ─────────────────────────────────────
      try {
        await options.paymentService.handleWebhookEvent(
          eventName,
          payload,
          eventId,
        );

        // Mark as processed
        if (eventId) {
          await dynamicFrom(admin, "payment_events")
            .update({ processed: true, processing_at: null })
            .eq("event_hash", eventId);
        }
      } catch (processingError) {
        const errorMessage =
          processingError instanceof Error
            ? processingError.message
            : "Unknown error";

        structuredLogger.error("payment_webhook_processing_failed", {
          error: errorMessage,
          eventName,
        });

        // Record error in audit trail
        if (eventId) {
          await dynamicFrom(admin, "payment_events")
            .update({ error_message: errorMessage, processing_at: null })
            .eq("event_hash", eventId);
        }

        return reply.code(500).send({ error: "Webhook processing failed" });
      }

      return reply.code(200).send({ received: true });
    });
  });
}

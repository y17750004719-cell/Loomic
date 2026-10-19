import type { FastifyInstance, FastifyReply } from "fastify";

import type { Change2ProBalanceService } from "../generation/providers/change2pro-balance.js";
import type { RequestAuthenticator } from "../supabase/user.js";

export async function registerProviderBalanceRoute(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    balanceService: Change2ProBalanceService;
  },
) {
  app.get("/api/provider/balance", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return unauthorized(reply);
    try {
      return reply.send({
        provider: "change2pro",
        balance: await options.balanceService.getBalance(),
      });
    } catch {
      return reply.code(502).send({
        error: {
          code: "provider_balance_failed",
          message: "Unable to query provider balance.",
        },
      });
    }
  });
}

function unauthorized(reply: FastifyReply) {
  return reply.code(401).send({
    error: {
      code: "unauthorized",
      message: "Missing or invalid bearer token.",
    },
  });
}

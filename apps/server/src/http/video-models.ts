import type { FastifyInstance } from "fastify";
import { getAvailableVideoModels } from "../generation/providers/registry.js";

export async function registerVideoModelRoutes(app: FastifyInstance) {
  app.get("/api/video-models", async (_request, reply) => {
    const models = getAvailableVideoModels();

    const annotated = models.map((m) => ({
      id: m.id,
      displayName: m.displayName,
      description: m.description,
      iconUrl: m.iconUrl,
      provider: m.provider,
      ...(m.model ? { model: m.model } : {}),
      ...(m.providerId ? { providerId: m.providerId } : {}),
      ...(m.connectionId ? { connectionId: m.connectionId } : {}),
      ...(m.protocol ? { protocol: m.protocol } : {}),
      capabilities: m.capabilities,
      limits: m.limits,
      pricing: m.pricing,
    }));

    return reply.code(200).send({ models: annotated });
  });
}

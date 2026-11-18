import type { FastifyInstance } from "fastify";
import { getAvailableVideoModels } from "../generation/providers/registry.js";

export async function registerVideoModelRoutes(app: FastifyInstance) {
  app.get("/api/video-models", async (_request, reply) => {
    const models = getAvailableVideoModels();

    const annotated = models.map((m) => {
      const { details, ...model } = m;
      const providerDetails =
        details && typeof details === "object" && !Array.isArray(details)
          ? details
          : {};
      return {
        ...model,
        ...providerDetails,
        id: model.id,
        provider: model.provider,
      };
    });

    return reply.code(200).send({ models: annotated });
  });
}

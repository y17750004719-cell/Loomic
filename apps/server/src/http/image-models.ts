import type { FastifyInstance } from "fastify";
import { getAvailableImageModels } from "../generation/providers/registry.js";

export async function registerImageModelRoutes(app: FastifyInstance) {
  app.get("/api/image-models", async (request, reply) => {
    const models = getAvailableImageModels(
      (request.query as { imageTools?: string }).imageTools === "true",
    );

    const annotated = models.map((m) => {
      const caps = m.imageCapabilities;
      return {
        id: m.id,
        displayName: m.displayName,
        description: m.description,
        iconUrl: m.iconUrl,
        provider: m.provider,
        ...(m.providerId ? { providerId: m.providerId } : {}),
        ...(m.connectionId ? { connectionId: m.connectionId } : {}),
        ...(m.protocol ? { protocol: m.protocol } : {}),
        ...(m.model ? { model: m.model } : {}),
        ...(m.capabilityModel ? { capabilityModel: m.capabilityModel } : {}),
        ...(m.connectionId ? { capabilities: ["image"] } : {}),
        ...(caps?.outputFormats.length ? { supportsOutputFormat: true } : {}),
        ...(caps?.svg && caps.outputFormats.includes("svg")
          ? { supportsSvgOutput: true }
          : {}),
        ...(m.imageCapabilities
          ? { imageCapabilities: m.imageCapabilities }
          : {}),
        ...(m.optionsProvider ? { optionsProvider: m.optionsProvider } : {}),
        ...(caps?.gif && caps.outputFormats.includes("gif")
          ? { supportsGifAnimation: true }
          : {}),
      };
    });

    return reply.code(200).send({ models: annotated });
  });
}

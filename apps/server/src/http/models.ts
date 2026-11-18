import type { FastifyInstance } from "fastify";
import { classifyProviderModel } from "../addons/registry.js";
import { createDefaultModelSpecifier } from "../agent/deep-agent.js";
import { resolveModelContext } from "../config/model-profiles.js";

import {
  type ModelInfo,
  classifyConnectionModel,
  modelListResponseSchema,
} from "@loomic/shared";
import { type ServerEnv, providerConnectionRoute } from "../config/env.js";

const GOOGLE_MODELS: ModelInfo[] = [
  // Gemini 3 series (Preview)
  {
    id: "google:gemini-3.1-pro-preview",
    name: "Gemini 3.1 Pro",
    provider: "google",
  },
  {
    id: "google:gemini-3-flash-preview",
    name: "Gemini 3 Flash",
    provider: "google",
  },
  {
    id: "google:gemini-3.1-flash-lite-preview",
    name: "Gemini 3.1 Flash Lite",
    provider: "google",
  },
  // Gemini 2.5 series (GA)
  { id: "google:gemini-2.5-pro", name: "Gemini 2.5 Pro", provider: "google" },
  {
    id: "google:gemini-2.5-flash",
    name: "Gemini 2.5 Flash",
    provider: "google",
  },
  {
    id: "google:gemini-2.5-flash-lite",
    name: "Gemini 2.5 Flash Lite",
    provider: "google",
  },
];

export async function registerModelRoutes(
  app: FastifyInstance,
  env: ServerEnv,
) {
  app.get("/api/models", async (_request, reply) => {
    const models: ModelInfo[] = [];
    if (env.googleApiKey || env.googleVertexProject)
      models.push(...GOOGLE_MODELS);
    for (const connection of env.providerConnections) {
      if (!connection.enabled || !connection.apiKey) continue;
      models.push(
        ...connection.models
          .filter(
            (model) => classifyProviderModel(connection, model) === "chat",
          )
          .map((model) => ({
            id: `${connection.providerId}/${providerConnectionRoute(connection)}:${model}`,
            name: model,
            displayName: model,
            model,
            provider: connection.providerId,
            providerId: connection.providerId,
            connectionId: connection.connectionId,
            protocol: connection.protocol,
            capabilities: connection.capabilities,
          })),
      );
    }
    return reply.code(200).send(
      modelListResponseSchema.parse({
        defaultModel: createDefaultModelSpecifier(env),
        models: [
          ...new Map(
            models.map((model) => [
              model.id,
              { ...model, context: resolveModelContext(model.id, env).profile },
            ]),
          ).values(),
        ],
      }),
    );
  });
}

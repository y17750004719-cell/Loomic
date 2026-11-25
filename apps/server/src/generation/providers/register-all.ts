/**
 * Centralized provider registration.
 *
 * Both the HTTP server (app.ts) and the background worker (worker.ts) need the
 * same set of image/video generation providers. This module is the single
 * source of truth so that adding a new provider only requires a change here.
 */
import { classifyConnectionModel } from "@loomic/shared";
import { bridgeAddon, getProviderAddon } from "../../addons/registry.js";
import type { ServerEnv } from "../../config/env.js";
import { GoogleImageProvider } from "./google-image.js";
import { GoogleVertexImageProvider } from "./google-vertex-image.js";
import { GoogleVertexVideoProvider } from "./google-vertex-video.js";
import { GoogleVideoProvider } from "./google-video.js";
import { MetasoVideoProvider } from "./metaso-video.js";
import { OpenAIImageProvider } from "./openai-image.js";
import { OpenAIVideoProvider } from "./openai-video.js";
import { registerImageProvider, registerVideoProvider } from "./registry.js";
import { ReplicateImageProvider } from "./replicate-image.js";
import { ReplicateVideoProvider } from "./replicate-video.js";
import { VolcesImageProvider } from "./volces-image.js";

/**
 * Register all available generation providers based on the provided env config.
 *
 * Each provider is only registered when its required API key is present,
 * keeping the behaviour identical to the previous inline registration while
 * ensuring every process gets the full set.
 */
export function registerAllProviders(env: ServerEnv): void {
  // Metaso — MiniMax H3 V2 video
  if (env.metasoApiKey) {
    registerVideoProvider(
      new MetasoVideoProvider(env.metasoApiKey, env.metasoApiBase),
    );
  }

  // Replicate — image + video
  if (env.replicateApiToken) {
    registerImageProvider(new ReplicateImageProvider(env.replicateApiToken));
    registerVideoProvider(new ReplicateVideoProvider(env.replicateApiToken));
  }

  // Google Developer API — image + video
  if (env.googleApiKey) {
    registerImageProvider(new GoogleImageProvider(env.googleApiKey));
    registerVideoProvider(new GoogleVideoProvider(env.googleApiKey));
  }

  // Google Vertex AI — image + video (coexists with Developer API)
  // Image/LLM models use the default location (global), while video models
  // require a separate regional endpoint (us-central1).
  if (env.googleVertexProject && env.googleVertexLocation) {
    const vertexConfig = {
      project: env.googleVertexProject,
      location: env.googleVertexLocation,
    };
    registerImageProvider(new GoogleVertexImageProvider(vertexConfig));

    const videoLocation =
      env.googleVertexVideoLocation ?? env.googleVertexLocation;
    registerVideoProvider(
      new GoogleVertexVideoProvider({
        project: env.googleVertexProject,
        location: videoLocation,
      }),
    );
  }

  // Chat models use the agent model factory; categorize media models individually.
  for (const connection of env.providerConnections) {
    if (!connection.enabled || !connection.apiKey) continue;
    const providerName = `${connection.providerId}/${connection.connectionId}`;
    const addon = getProviderAddon(connection);
    if (addon) {
      if (!("createImageProvider" in addon)) continue;
      const image = addon.createImageProvider(connection);
      const video = addon.createVideoProvider(connection);
      if (image) registerImageProvider(bridgeAddon(image));
      if (video) registerVideoProvider(bridgeAddon(video));
      continue;
    }
    const videoModels = [...new Set(connection.models)].filter(
      (model) =>
        classifyConnectionModel(model, connection.modelRules) === "video",
    );
    if (videoModels.length > 0) {
      const modelMap = Object.fromEntries(
        videoModels.map((model) => [`${providerName}:${model}`, model]),
      );
      registerVideoProvider(
        connection.protocol === "gemini"
          ? new GoogleVideoProvider(connection.apiKey, {
              name: providerName,
              baseUrl: connection.baseUrl,
              modelMap,
              providerId: connection.providerId,
              connectionId: connection.connectionId,
              protocol: connection.protocol,
            })
          : new OpenAIVideoProvider(
              connection.apiKey,
              connection.baseUrl,
              providerName,
              modelMap,
              {
                providerId: connection.providerId,
                connectionId: connection.connectionId,
                protocol: connection.protocol,
              },
            ),
      );
    }
    const imageModels = [...new Set(connection.models)].filter(
      (model) =>
        classifyConnectionModel(model, connection.modelRules) === "image",
    );
    if (imageModels.length === 0) continue;
    const modelMap = Object.fromEntries(
      imageModels.map((model) => [`${providerName}:${model}`, model]),
    );
    const models = imageModels.map((model) => ({
      id: `${providerName}:${model}`,
      model,
      displayName: model,
      description: `${connection.providerId} ${connection.connectionId} image model`,
      ...(connection.modelRules?.[model]?.baseModel
        ? { capabilityModel: connection.modelRules[model].baseModel }
        : {}),
      providerId: connection.providerId,
      connectionId: connection.connectionId,
      protocol: connection.protocol,
    }));
    // Keep the route prefix in the public model ID so identical model names
    // from different image connections cannot resolve to the wrong key.

    if (
      connection.protocol === "openai-image" ||
      connection.protocol === "responses" ||
      connection.protocol === "chat-completions"
    ) {
      registerImageProvider(
        new OpenAIImageProvider(connection.apiKey, connection.baseUrl, {
          name: providerName,
          models,
          modelMap,
        }),
      );
    } else if (connection.protocol === "gemini") {
      registerImageProvider(
        new GoogleImageProvider(connection.apiKey, {
          name: providerName,
          baseUrl: connection.baseUrl,
          models,
          modelMap,
        }),
      );
    }
  }

  // Volces — image only
  if (env.volcesApiKey) {
    registerImageProvider(
      new VolcesImageProvider(env.volcesApiKey, env.volcesBaseUrl),
    );
  }
}

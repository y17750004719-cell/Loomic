/**
 * Centralized provider registration.
 *
 * Both the HTTP server (app.ts) and the background worker (worker.ts) need the
 * same set of image/video generation providers. This module is the single
 * source of truth so that adding a new provider only requires a change here.
 */
import type { ServerEnv } from "../../config/env.js";
import { GoogleImageProvider } from "./google-image.js";
import { GoogleVertexImageProvider } from "./google-vertex-image.js";
import { GoogleVertexVideoProvider } from "./google-vertex-video.js";
import { GoogleVideoProvider } from "./google-video.js";
import { MetasoVideoProvider } from "./metaso-video.js";
import { OpenAIImageProvider } from "./openai-image.js";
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

  // Configured change2pro image connections. Chat connections are resolved by
  // the agent model factory and are intentionally not registered here.
  for (const connection of env.providerConnections) {
    if (
      !connection.enabled ||
      !connection.apiKey ||
      !connection.capabilities.includes("image")
    )
      continue;
    const providerName = `${connection.providerId}/${connection.connectionId}`;
    const modelMap = Object.fromEntries(
      connection.models.map((model) => [`${providerName}:${model}`, model]),
    );
    const models = connection.models.map((model) => ({
      id: `${providerName}:${model}`,
      model,
      displayName: model,
      description: `${connection.providerId} ${connection.connectionId} image model`,
      providerId: connection.providerId,
      connectionId: connection.connectionId,
      protocol: connection.protocol,
    }));
    // Keep the route prefix in the public model ID so identical model names
    // from different image connections cannot resolve to the wrong key.

    if (connection.protocol === "openai-image") {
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

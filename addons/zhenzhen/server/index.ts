import type { AddonConnection } from "@loomic/addon-sdk";
import { zhenzhenPlugin } from "../addon.js";
import { isZhenzhenImageModel } from "../image-options.js";
import { ZHENZHEN_CONFIG } from "../config.js";
import type { ImageGenerateParams } from "../image-types.js";
import {
  normalizeLegacyImageJobOptions,
  normalizeLegacyImageOutputOptions,
} from "../legacy-image-options.js";
import { createZhenzhenChatModel } from "./chat-adapter.js";
import { ZhenzhenImageProvider } from "./image-adapter.js";
import {
  getZhenzhenImageDimensions,
  zhenzhenImageRequestSchema,
} from "./image-schema.js";
import {
  initializeZhenzhenConnections,
  isValidSettingsPatch,
  keySource,
  synchronizeZhenzhenKeys,
} from "./settings.js";
import { getZhenzhenVideoModel } from "./video-models.js";
import { ZhenzhenVideoProvider } from "./video-provider.js";
export const zhenzhenServerPlugin = {
  ...zhenzhenPlugin,
  normalizeImageOptions: normalizeLegacyImageOutputOptions,
  normalizeImageJobOptions: normalizeLegacyImageJobOptions,
  initializeConnections: initializeZhenzhenConnections,
  synchronizeKeys: synchronizeZhenzhenKeys,
  isValidSettingsPatch,
  keySource,
  builtin: {
    providerId: "ZHENZHEN",
    displayName: "ZHENZHEN",
    description: "ZHENZHEN chat, asynchronous image and video generation",
  },
  createImageProvider(connection: AddonConnection) {
    if (
      connection.connectionId !== ZHENZHEN_CONFIG.connectionId ||
      connection.protocol !== ZHENZHEN_CONFIG.protocol
    )
      return;
    const name = `${connection.providerId}/${connection.connectionId}`;
    return new ZhenzhenImageProvider(connection.apiKey ?? "", {
      name,
      models: [...new Set(connection.models)]
        .filter((model) => zhenzhenPlugin.classifyModel(model) === "image")
        .map((model) => ({
          id: `${name}:${model}`,
          model,
          displayName: model,
          description: "ZHENZHEN asynchronous image generation",
          providerId: connection.providerId,
          connectionId: connection.connectionId,
          protocol: connection.protocol,
        })),
    });
  },
  createVideoProvider(connection: AddonConnection) {
    if (connection.connectionId !== "z-video") return;
    const name = `${connection.providerId}/${connection.connectionId}`;
    return new ZhenzhenVideoProvider(connection.apiKey ?? "", {
      name,
      models: [...new Set(connection.models)].flatMap((model) => {
        const info = getZhenzhenVideoModel(model);
        return info
          ? [
              {
                ...info,
                id: `${name}:${model}`,
                providerId: connection.providerId,
                connectionId: connection.connectionId,
                protocol: connection.protocol,
              },
            ]
          : [];
      }),
    });
  },
  createChatModel: createZhenzhenChatModel,
  ownsImage: isZhenzhenImageModel,
  ownsVideo(model: unknown) {
    return typeof model === "string" && model.startsWith("ZHENZHEN/z-video:");
  },
  parseImageOptions(input: unknown) {
    return zhenzhenImageRequestSchema.parse(input);
  },
  imageDimensions(input: unknown) {
    return getZhenzhenImageDimensions(input as ImageGenerateParams);
  },
};

export { zhenzhenServerPlugin as providerPlugin };

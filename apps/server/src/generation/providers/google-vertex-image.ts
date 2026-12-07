import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import {
  calculateGeminiImageSize,
  getGeminiImageCapabilities,
  resolveGeminiImageOptions,
} from "@loomic/shared";

import { structuredLogger } from "../../utils/structured-logger.js";
import { assertCapabilities } from "../image-capabilities.js";
import type {
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ModelInfo,
} from "../types.js";
import { GenerationError, fetchAsBase64 } from "../utils.js";

// ── Constants ────────────────────────────────────────────────────────────

const PROVIDER_NAME = "google-vertex";

const ICON_GOOGLE =
  "https://tjzk.replicate.delivery/models_organizations_avatar/27e1e3fe-f766-4748-83b3-777bc282d8dd/1342004.png";

/**
 * Maps internal model IDs (with `google-vertex/` prefix) to the
 * actual Gemini API model name.
 */
const MODEL_MAP: Record<string, string> = {
  "google-vertex/gemini-2.5-flash-image": "gemini-2.5-flash-image",
  "google-vertex/gemini-3.1-flash-image-preview":
    "gemini-3.1-flash-image-preview",
  "google-vertex/gemini-3-pro-image-preview": "gemini-3-pro-image-preview",
};

const GOOGLE_VERTEX_IMAGE_MODELS: readonly ModelInfo[] = [
  {
    id: "google-vertex/gemini-3-pro-image-preview",
    displayName: "Nano Banana Pro (Vertex)",
    description:
      "Google Gemini 3 Pro image generation & editing preview via Vertex AI. Image input: up to 14 images. Up to 4K resolution. Best quality with advanced reasoning.",
    iconUrl: ICON_GOOGLE,
  },
  {
    id: "google-vertex/gemini-3.1-flash-image-preview",
    displayName: "Nano Banana 2 (Vertex)",
    description:
      "Google Gemini 3.1 image generation & editing preview via Vertex AI. Image input: up to 14 images. Faster generation, newest capabilities.",
    iconUrl: ICON_GOOGLE,
  },
  {
    id: "google-vertex/gemini-2.5-flash-image",
    displayName: "Nano Banana (Vertex)",
    description:
      "Google Gemini native image generation & editing via Vertex AI. Image input: up to 14 images. Best balance of speed and quality.",
    iconUrl: ICON_GOOGLE,
  },
];

/** Gemini finish reasons that indicate content policy / safety blocks. */
const SAFETY_FINISH_REASONS = new Set([
  "SAFETY",
  "IMAGE_SAFETY",
  "PROHIBITED_CONTENT",
  "IMAGE_PROHIBITED_CONTENT",
  "IMAGE_RECITATION",
]);

// ── Provider ─────────────────────────────────────────────────────────────

export interface GoogleVertexConfig {
  project: string;
  location: string;
}

export class GoogleVertexImageProvider implements ImageProvider {
  readonly name = PROVIDER_NAME;
  readonly models = GOOGLE_VERTEX_IMAGE_MODELS.map((model) => {
    const capabilityModel = MODEL_MAP[model.id] ?? model.id;
    const capabilities = getGeminiImageCapabilities(capabilityModel);
    return {
      ...model,
      capabilityModel,
      optionsProvider: "gemini" as const,
      imageCapabilities: {
        outputFormats: ["png"] as const,
        qualities: [],
        resolutions: capabilities.resolutions,
        defaultResolution: capabilities.defaultResolution,
        providerAspectRatio: "omit" as const,
        aspectRatios: Object.values(capabilities.ratios),
        inputModes: ["text-to-image", "image-to-image"] as const,
        maxInputImages: capabilities.maxInputImages,
        maxOutputs: 1,
        ...(capabilities.thinkingLevels
          ? {
              thinkingLevels: capabilities.thinkingLevels,
              defaultThinkingLevel: capabilities.defaultThinkingLevel,
            }
          : {}),
      },
    };
  });

  private client: GoogleGenAI;

  constructor(config: GoogleVertexConfig) {
    this.client = new GoogleGenAI({
      vertexai: true,
      project: config.project,
      location: config.location,
      httpOptions: {
        timeout: 30 * 60 * 1000,
        retryOptions: { attempts: 1 },
      },
    });
    structuredLogger.info("google_vertex_image_initialized", {
      project: config.project,
      location: config.location,
    });
  }

  validateParams(params: ImageGenerateParams): void {
    const caps = this.models.find(
      (item) => item.id === params.model,
    )?.imageCapabilities;
    assertCapabilities(caps, params);
    const model = MODEL_MAP[params.model] ?? params.model;
    try {
      resolveGeminiImageOptions({ ...params, model });
    } catch (error) {
      throw new GenerationError(
        this.name,
        "invalid_input",
        error instanceof Error
          ? error.message
          : "Invalid Gemini image options.",
      );
    }
  }

  async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
    const apiModel = MODEL_MAP[params.model];
    if (!apiModel) {
      throw new GenerationError(
        PROVIDER_NAME,
        "model_not_found",
        `Unknown Google Vertex image model: ${params.model}`,
      );
    }

    this.validateParams(params);
    const options = resolveGeminiImageOptions({ ...params, model: apiModel });
    const { aspectRatio } = options;
    const imageSize =
      options.resolution === "auto" ||
      !getGeminiImageCapabilities(apiModel).supportsImageSize
        ? undefined
        : options.resolution === "0.5k"
          ? "512"
          : options.resolution.toUpperCase();

    // Build content parts: text prompt + optional input images.
    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [{ text: params.prompt }];

    if (params.inputImages?.length) {
      const fetched = await Promise.all(
        params.inputImages.map((url) => fetchAsBase64(PROVIDER_NAME, url)),
      );
      for (const img of fetched) {
        parts.push({
          inlineData: { mimeType: img.mimeType, data: img.data },
        });
      }
    }

    let response: Awaited<
      ReturnType<typeof this.client.models.generateContent>
    >;
    structuredLogger.debug("gemini_image_request", {
      provider: PROVIDER_NAME,
      apiModel,
      apiMode: "generateContent",
      aspectRatioMode: params.aspectRatioMode ?? null,
      hasAspectRatio: !params.aspectRatioMode,
      imageSize: imageSize ?? null,
      inputImageCount: params.inputImages?.length ?? 0,
    });
    try {
      response = await this.client.models.generateContent({
        model: apiModel,
        contents: [{ role: "user", parts }],
        config: {
          responseModalities: ["IMAGE"],
          ...(!params.aspectRatioMode || imageSize
            ? {
                imageConfig: {
                  ...(!params.aspectRatioMode ? { aspectRatio } : {}),
                  ...(imageSize ? { imageSize } : {}),
                },
              }
            : {}),
          ...(options.thinkingLevel
            ? {
                thinkingConfig: {
                  thinkingLevel:
                    options.thinkingLevel === "high"
                      ? ThinkingLevel.HIGH
                      : ThinkingLevel.MINIMAL,
                },
              }
            : {}),
        },
      });
    } catch (err) {
      throw new GenerationError(
        PROVIDER_NAME,
        "api_error",
        `Vertex AI Gemini API error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    // Check for safety blocks.
    const candidate = response.candidates?.[0];
    if (
      candidate?.finishReason &&
      SAFETY_FINISH_REASONS.has(candidate.finishReason)
    ) {
      throw new GenerationError(
        PROVIDER_NAME,
        "safety_filter",
        `Image generation blocked by safety filter (reason: ${candidate.finishReason})`,
      );
    }

    if (response.promptFeedback?.blockReason) {
      throw new GenerationError(
        PROVIDER_NAME,
        "safety_filter",
        `Prompt blocked by safety filter (reason: ${response.promptFeedback.blockReason})`,
      );
    }

    // Extract base64 image from response parts.
    const imagePart = candidate?.content?.parts?.find(
      (p) => p.inlineData?.data,
    );
    const inlineData = imagePart?.inlineData;

    if (!inlineData?.data) {
      throw new GenerationError(
        PROVIDER_NAME,
        "no_output",
        "Vertex AI Gemini returned no image data in response",
      );
    }

    const mimeType = inlineData.mimeType ?? "image/png";
    const dataUri = `data:${mimeType};base64,${inlineData.data}`;
    const { width, height } = calculateGeminiImageSize({
      ...params,
      model: apiModel,
    });

    return { url: dataUri, mimeType, width, height };
  }
}

import { GoogleGenAI } from "@google/genai";

import type {
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ModelInfo,
} from "../types.js";
import {
  GenerationError,
  QUALITY_TO_BASE_SIZE,
  aspectRatioToDimensions,
  fetchAsBase64,
} from "../utils.js";

// ── Constants ────────────────────────────────────────────────────────────

const PROVIDER_NAME = "google";

const ICON_GOOGLE =
  "https://tjzk.replicate.delivery/models_organizations_avatar/27e1e3fe-f766-4748-83b3-777bc282d8dd/1342004.png";

/**
 * Maps our internal model IDs (with `google-official/` prefix) to the
 * actual Gemini API model name. The prefix avoids collision with
 * Replicate-hosted `google/*` models.
 */
const MODEL_MAP: Record<string, string> = {
  "google-official/gemini-2.5-flash-image": "gemini-2.5-flash-image",
  "google-official/gemini-3.1-flash-image-preview":
    "gemini-3.1-flash-image-preview",
  "google-official/gemini-3-pro-image-preview": "gemini-3-pro-image-preview",
};

const GOOGLE_IMAGE_MODELS: readonly ModelInfo[] = [
  {
    id: "google-official/gemini-3-pro-image-preview",
    displayName: "Nano Banana Pro",
    description:
      "Google Gemini 3 Pro image generation & editing preview. Image input: up to 14 images. Up to 4K resolution. Best quality with advanced reasoning.",
    iconUrl: ICON_GOOGLE,
  },
  {
    id: "google-official/gemini-3.1-flash-image-preview",
    displayName: "Nano Banana 2",
    description:
      "Google Gemini 3.1 image generation & editing preview. Image input: up to 14 images. Faster generation, newest capabilities.",
    iconUrl: ICON_GOOGLE,
  },
  {
    id: "google-official/gemini-2.5-flash-image",
    displayName: "Nano Banana",
    description:
      "Google Gemini native image generation & editing via direct API. Image input: up to 14 images. Stable. Best balance of speed and quality.",
    iconUrl: ICON_GOOGLE,
  },
];

export type GoogleImageProviderOptions = {
  name?: string;
  baseUrl?: string;
  models?: readonly ModelInfo[];
  modelMap?: Record<string, string>;
};

/** Semantic quality → Gemini imageSize param. */
const QUALITY_TO_IMAGE_SIZE: Record<string, string> = {
  standard: "1K",
  hd: "2K",
  ultra: "4K",
};

/** Gemini finish reasons that indicate content policy / safety blocks. */
const SAFETY_FINISH_REASONS = new Set([
  "SAFETY",
  "IMAGE_SAFETY",
  "PROHIBITED_CONTENT",
  "IMAGE_PROHIBITED_CONTENT",
  "IMAGE_RECITATION",
]);

// ── Provider ─────────────────────────────────────────────────────────────

export class GoogleImageProvider implements ImageProvider {
  readonly name: string;
  readonly models: readonly ModelInfo[];

  private client: GoogleGenAI;
  private modelMap: Record<string, string>;
  private apiKey: string;

  constructor(apiKey: string, options: GoogleImageProviderOptions = {}) {
    this.name = options.name ?? PROVIDER_NAME;
    this.models = options.models ?? GOOGLE_IMAGE_MODELS;
    this.modelMap = options.modelMap ?? MODEL_MAP;
    this.apiKey = apiKey;
    this.client = new GoogleGenAI({
      apiKey,
      ...(options.baseUrl
        ? {
            httpOptions: {
              baseUrl: options.baseUrl,
              apiVersion: "v1beta",
            },
          }
        : { apiVersion: "v1beta" }),
    });
  }

  async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
    const apiModel =
      this.modelMap[params.model] ??
      (this.name === PROVIDER_NAME ? undefined : params.model);
    if (!apiModel) {
      throw new GenerationError(
        this.name,
        "model_not_found",
        `Unknown Google image model: ${params.model}`,
      );
    }

    const aspectRatio = params.aspectRatio ?? "1:1";
    const imageSize = QUALITY_TO_IMAGE_SIZE[params.quality ?? "hd"] ?? "2K";
    // Note: outputFormat is ignored — Gemini API does not support output format
    // selection; it always returns PNG via inlineData.

    // Build content parts: text prompt + optional input images.
    const parts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [{ text: params.prompt }];

    if (params.inputImages?.length) {
      const fetched = await Promise.all(
        params.inputImages.map((url) => fetchAsBase64(this.name, url)),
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
    try {
      response = await this.client.models.generateContent({
        model: apiModel,
        contents: [{ role: "user", parts }],
        config: {
          responseModalities: ["IMAGE"],
          imageConfig: {
            aspectRatio,
            imageSize,
          },
        },
      });
    } catch (err) {
      throw new GenerationError(
        this.name,
        "api_error",
        formatGeminiError(err, this.apiKey),
      );
    }

    // Check for safety blocks.
    const candidate = response.candidates?.[0];
    if (
      candidate?.finishReason &&
      SAFETY_FINISH_REASONS.has(candidate.finishReason)
    ) {
      throw new GenerationError(
        this.name,
        "safety_filter",
        `Image generation blocked by safety filter (reason: ${candidate.finishReason})`,
      );
    }

    if (response.promptFeedback?.blockReason) {
      throw new GenerationError(
        this.name,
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
        this.name,
        "no_output",
        "Gemini returned no image data in response",
      );
    }

    const mimeType = inlineData.mimeType ?? "image/png";
    const dataUri = `data:${mimeType};base64,${inlineData.data}`;
    const { width, height } = aspectRatioToDimensions(
      aspectRatio,
      QUALITY_TO_BASE_SIZE[params.quality ?? "hd"],
    );

    return { url: dataUri, mimeType, width, height };
  }
}

function formatGeminiError(error: unknown, apiKey: string): string {
  const status =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
      ? error.status
      : undefined;

  if (status === 401 || status === 403) {
    return `Gemini image API rejected the credentials (HTTP ${status}).`;
  }
  if (status === 404) {
    return "Gemini image API route or model was not found (HTTP 404). Check the connection URL and model.";
  }
  if (status === 429) {
    return "Gemini image API rate limit exceeded (HTTP 429).";
  }

  let message = error instanceof Error ? error.message : String(error);
  if (apiKey) message = message.split(apiKey).join("[redacted]");
  message = message
    .replace(/https?:\/\/[^\s)]+/gi, "[redacted-url]")
    .replace(
      /(api[-_ ]?key|authorization)\s*[:=]\s*[^,\s}]+/gi,
      "$1=[redacted]",
    );
  return `Gemini image API error${status ? ` (HTTP ${status})` : ""}: ${message}`;
}

import OpenAI, { toFile } from "openai";

import { structuredLogger } from "../../utils/structured-logger.js";
import type {
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ImageQuality,
  ModelInfo,
} from "../types.js";
import {
  GenerationError,
  aspectRatioToDimensions,
  downloadImageBuffer,
} from "../utils.js";

// Quality to base resolution mapping (GPT-Image 2.5 max: 3840×2160)
const QUALITY_TO_BASE_SIZE: Record<ImageQuality, number> = {
  standard: 1024, // 1K
  hd: 2048, // 2K (default)
  ultra: 3840, // 4K (max supported by GPT-Image 2.5)
};

export class OpenAIImageProvider implements ImageProvider {
  readonly name: string;
  readonly models: readonly ModelInfo[];
  private client: OpenAI;
  private modelMap: Record<string, string>;
  private apiKey: string;

  constructor(
    apiKey: string,
    baseURL?: string,
    options?: {
      name?: string;
      models?: readonly ModelInfo[];
      modelMap?: Record<string, string>;
      /** Test-only transport override; production uses the OpenAI SDK default. */
      fetch?: typeof fetch;
    },
  ) {
    this.name = options?.name ?? "openai";
    this.models = options?.models ?? [];
    this.modelMap = options?.modelMap ?? {};
    this.apiKey = apiKey;
    this.client = new OpenAI({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
      ...(options?.fetch ? { fetch: options.fetch, maxRetries: 0 } : {}),
    });
  }

  async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
    // Use quality parameter to determine base resolution
    const baseSize = QUALITY_TO_BASE_SIZE[params.quality ?? "hd"];
    const { width, height } = aspectRatioToDimensions(
      params.aspectRatio ?? "1:1",
      baseSize,
      8_294_400,
    );
    const size = `${width}x${height}`;

    try {
      // Internal routing: use images.edit() when inputImages provided
      if (params.inputImages?.length) {
        structuredLogger.info("openai_image_edit_mode", {
          provider: this.name,
        });

        // Download first input image and convert to Uploadable
        const imageUrl = params.inputImages[0];
        if (!imageUrl) {
          throw new GenerationError(
            this.name,
            "invalid_input",
            "inputImages array is empty",
          );
        }
        const buffer = await downloadImageBuffer(
          imageUrl,
          `${this.name}: failed to download input image for editing`,
        );
        const imageFile = await toFile(buffer, "input.png", {
          type: "image/png",
        });

        const response = await this.client.images.edit({
          image: imageFile,
          prompt: params.prompt,
          model: this.modelMap[params.model] ?? params.model,
          size: size as "1024x1024",
          n: 1,
        });

        const output = response.data?.[0];
        if (output?.b64_json) {
          return {
            url: `data:image/png;base64,${output.b64_json}`,
            mimeType: "image/png",
            width,
            height,
          };
        }
        if (output?.url) {
          return { url: output.url, mimeType: "image/png", width, height };
        }

        throw new GenerationError(
          this.name,
          "no_output",
          "OpenAI edit API returned no image data",
        );
      }

      // Text-to-image path: use images.generate()
      const response = await this.client.images.generate({
        model: this.modelMap[params.model] ?? params.model,
        prompt: params.prompt,
        size: size as "1024x1024",
        n: 1,
      });

      const output = response.data?.[0];
      if (output?.url) {
        return { url: output.url, mimeType: "image/png", width, height };
      }

      // OpenAI-compatible gateways may return base64 instead of a hosted URL.
      if (output?.b64_json) {
        return {
          url: `data:image/png;base64,${output.b64_json}`,
          mimeType: "image/png",
          width,
          height,
        };
      }

      throw new GenerationError(
        this.name,
        "no_output",
        "OpenAI returned no image URL or base64 image data",
      );
    } catch (error) {
      if (error instanceof GenerationError) throw error;
      throw new GenerationError(
        this.name,
        "api_error",
        formatOpenAIError(error, this.apiKey),
      );
    }
  }
}

function formatOpenAIError(error: unknown, apiKey: string): string {
  const status =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
      ? error.status
      : undefined;

  if (status === 401 || status === 403) {
    return `OpenAI image API rejected the credentials (HTTP ${status}).`;
  }
  if (status === 404) {
    return "OpenAI image API route or model was not found (HTTP 404). Check the connection URL and model.";
  }
  if (status === 429) {
    return "OpenAI image API rate limit exceeded (HTTP 429).";
  }

  let message = error instanceof Error ? error.message : "Unknown OpenAI error";
  if (apiKey) message = message.split(apiKey).join("[redacted]");
  message = message
    .replace(/https?:\/\/[^\s)]+/gi, "[redacted-url]")
    .replace(
      /(api[-_ ]?key|authorization)\s*[:=]\s*[^,\s}]+/gi,
      "$1=[redacted]",
    );
  return `OpenAI image API error${status ? ` (HTTP ${status})` : ""}: ${message}`;
}

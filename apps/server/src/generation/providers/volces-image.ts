import { resolveImageOptions } from "@loomic/shared";
import type { ImageModelCapabilities } from "@loomic/shared";
import { assertCapabilities } from "../image-capabilities.js";
import type {
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ModelInfo,
} from "../types.js";
import { GenerationError, getImageDimensions } from "../utils.js";

const DEFAULT_BASE_URL = "https://ark.cn-beijing.volces.com/api/v3";

const VOLCES_IMAGE_CAPABILITIES: ImageModelCapabilities = {
  outputFormats: [],
  qualities: [],
  resolutions: ["1k", "2k", "4k", "auto"],
  inputModes: ["text-to-image"],
  maxInputImages: 0,
  maxOutputs: 1,
};

export class VolcesImageProvider implements ImageProvider {
  readonly name = "volces";
  // Ark accepts configured endpoints, not a generic "seedream" model ID.
  readonly models = [] as const;
  private apiKey: string;
  private baseURL: string;

  constructor(apiKey: string, baseURL?: string) {
    this.apiKey = apiKey;
    this.baseURL = baseURL ?? DEFAULT_BASE_URL;
  }

  validateParams(params: ImageGenerateParams): void {
    assertCapabilities(VOLCES_IMAGE_CAPABILITIES, params);
  }

  async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
    this.validateParams(params);
    const { width, height } = getImageDimensions(params);
    const options = resolveImageOptions(params);

    const body = {
      model: params.model,
      prompt: params.prompt,
      ...(options.resolution === "auto" ? {} : { size: `${width}x${height}` }),
      n: params.n ?? 1,
    };

    const response = await fetch(`${this.baseURL}/images/generations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30 * 60 * 1000),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      throw new GenerationError(
        "volces",
        "api_error",
        `Volces API error ${response.status}: ${(errorBody as { error?: { message?: string } })?.error?.message ?? "Unknown error"}`,
      );
    }

    const data = (await response.json()) as {
      data: Array<{ url?: string; b64_json?: string }>;
    };
    const imageData = data.data[0];
    const url = imageData?.url;

    if (!url) {
      throw new GenerationError(
        "volces",
        "no_output",
        "Volces returned no image URL",
      );
    }

    return { url, mimeType: "image/png", width, height };
  }
}

import { resolveImageOptions } from "@loomic/shared";
import type { ImageModelCapabilities } from "@loomic/shared";
import { assertCapabilities } from "../image-capabilities.js";
import type {
  AsyncImagePrediction,
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ModelInfo,
} from "../types.js";
import {
  GenerationError,
  aspectRatioToDimensions,
  getImageDimensions,
} from "../utils.js";

const REPLICATE_API_BASE = "https://api.replicate.com/v1";
const MAX_PREDICTION_WAIT_MS = 30 * 60 * 1000;
const PREDICTION_POLL_INTERVAL_MS = 5_000;

/**
 * Image input parameter mapping per model.
 *
 * Replicate models use different parameter names for image input:
 * - `input_image`  (single URL string)  → Flux Kontext family
 * - `input_images` (array of URL strings) → OpenAI GPT Image
 * - `image_input`  (array of URL strings) → Google Nano Banana, ByteDance Seedream (default)
 */
const SINGLE_IMAGE_INPUT_MODELS = new Set([
  "black-forest-labs/flux-kontext-pro",
  "black-forest-labs/flux-kontext-max",
  "black-forest-labs/flux-1.1-pro",
  "black-forest-labs/flux-pro",
]);

const INPUT_IMAGES_MODELS = new Set([
  "openai/gpt-image-1.5",
  "openai/gpt-image-1",
]);

/**
 * Models that don't support any image input.
 */
const TEXT_ONLY_MODELS = new Set([
  "google/imagen-4",
  "google/imagen-3",
  "recraft-ai/recraft-v3",
]);

/**
 * Recraft uses a fixed pixel tier for each native aspect ratio.
 */
const RECRAFT_MODELS = new Set(["recraft-ai/recraft-v3"]);

const ICON_GOOGLE =
  "https://tjzk.replicate.delivery/models_organizations_avatar/27e1e3fe-f766-4748-83b3-777bc282d8dd/1342004.png";
const ICON_OPENAI = "https://github.com/openai.png";
const ICON_BFL =
  "https://tjzk.replicate.delivery/models_organizations_avatar/01ed70be-0d47-4a4a-85fb-32c02cdd4ab5/bfl.png";
const ICON_BYTEDANCE = "https://github.com/bytedance.png";
const ICON_RECRAFT = "https://github.com/recraft-ai.png";

const COMMON_RATIOS = [
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "9:16",
  "16:9",
  "21:9",
];
const NANO_RATIOS = [...COMMON_RATIOS, "4:5", "5:4"];
const FLUX_RATIOS = [...NANO_RATIOS, "9:21", "2:1", "1:2"];
const MODEL_ASPECT_RATIOS: Record<string, readonly string[]> = {
  "google/nano-banana-pro": NANO_RATIOS,
  "google/nano-banana-2": [...NANO_RATIOS, "1:4", "4:1", "1:8", "8:1"],
  "google/nano-banana": NANO_RATIOS,
  "google/imagen-4": ["1:1", "3:4", "4:3", "9:16", "16:9"],
  "openai/gpt-image-1.5": ["1:1", "3:2", "2:3"],
  "black-forest-labs/flux-kontext-pro": FLUX_RATIOS,
  "black-forest-labs/flux-kontext-max": FLUX_RATIOS,
  "bytedance/seedream-5-lite": COMMON_RATIOS,
  "bytedance/seedream-4.5": [...NANO_RATIOS, "9:21"],
  "bytedance/seedream-4": COMMON_RATIOS,
  "recraft-ai/recraft-v3": [
    ...NANO_RATIOS.filter((ratio) => ratio !== "21:9"),
    "1:2",
    "2:1",
    "7:5",
    "5:7",
    "3:5",
    "5:3",
  ],
};

const MODEL_OUTPUT_FORMATS: Record<
  string,
  Readonly<Partial<Record<"png" | "jpg" | "webp", string>>>
> = {
  "google/nano-banana-pro": { png: "png", jpg: "jpg" },
  "google/nano-banana-2": { png: "png", jpg: "jpg" },
  "google/nano-banana": { png: "png", jpg: "jpg" },
  "openai/gpt-image-1.5": { png: "png", jpg: "jpeg", webp: "webp" },
  "black-forest-labs/flux-kontext-pro": { png: "png", jpg: "jpg" },
  "black-forest-labs/flux-kontext-max": { png: "png", jpg: "jpg" },
  "bytedance/seedream-5-lite": { png: "png", jpg: "jpeg" },
};

const REPLICATE_IMAGE_MODELS: readonly ModelInfo[] = [
  // Google
  {
    id: "google/nano-banana-pro",
    displayName: "Nano Banana Pro",
    description:
      "Google's SOTA image generation & editing model. Image input: up to 14 images. Up to 4K resolution. Best for multi-reference editing.",
    iconUrl: ICON_GOOGLE,
  },
  {
    id: "google/nano-banana-2",
    displayName: "Nano Banana 2",
    description:
      "Fast image generation with conversational editing and character consistency. Image input: up to 14 images. Good for multi-image fusion.",
    iconUrl: ICON_GOOGLE,
  },
  {
    id: "google/nano-banana",
    displayName: "Nano Banana",
    description:
      "Google's image editing model in Gemini 2.5. Image input: up to 14 images. Best for editing & transformation tasks.",
    iconUrl: ICON_GOOGLE,
  },
  {
    id: "google/imagen-4",
    displayName: "Imagen 4",
    description:
      "Google's Imagen 4 flagship text-to-image model. Image input: NONE (text-only). Best pure text-to-image quality.",
    iconUrl: ICON_GOOGLE,
  },
  // OpenAI
  {
    id: "openai/gpt-image-1.5",
    displayName: "GPT Image 1.5",
    description:
      "OpenAI's latest image model with better instruction following. Image input: multiple images. Supports background transparency.",
    iconUrl: ICON_OPENAI,
  },
  // Black Forest Labs
  {
    id: "black-forest-labs/flux-kontext-max",
    displayName: "Flux Kontext Max",
    description:
      "Premium text-based image editing with maximum performance and improved typography. Image input: 1 image only. Best for single-image editing.",
    iconUrl: ICON_BFL,
  },
  {
    id: "black-forest-labs/flux-kontext-pro",
    displayName: "Flux Kontext Pro",
    description:
      "SOTA text-based image editing with excellent prompt following and consistent results. Image input: 1 image only. Best for single-image editing.",
    iconUrl: ICON_BFL,
  },
  // ByteDance
  {
    id: "bytedance/seedream-5-lite",
    displayName: "Seedream 5.0 Lite",
    description:
      "Image generation with built-in reasoning and example-based editing. Image input: multiple images. Up to 3K resolution.",
    iconUrl: ICON_BYTEDANCE,
  },
  {
    id: "bytedance/seedream-4.5",
    displayName: "Seedream 4.5",
    description:
      "Upgraded ByteDance model with stronger spatial understanding. Image input: multiple images. Up to 4K resolution.",
    iconUrl: ICON_BYTEDANCE,
  },
  {
    id: "bytedance/seedream-4",
    displayName: "Seedream 4",
    description:
      "Unified text-to-image generation and precise editing. Image input: multiple images. Up to 4K resolution.",
    iconUrl: ICON_BYTEDANCE,
  },
  // Recraft
  {
    id: "recraft-ai/recraft-v3",
    displayName: "Recraft V3",
    description:
      "SOTA text-to-image with long text rendering and wide style variety. Image input: NONE (text-only). #1 by Artificial Analysis benchmark.",
    iconUrl: ICON_RECRAFT,
  },
];

// ── Resolution → model-specific parameter translation ──────────────────────

type ResolutionMap = Record<
  string,
  Record<string, { param: string; value: string }>
>;

/**
 * Maps each model ID and resolution level to its native parameter.
 */
const RESOLUTION_MAP: ResolutionMap = {
  // Google Nano Banana Pro / 2: uses `resolution`
  "google/nano-banana-pro": {
    "1k": { param: "resolution", value: "1K" },
    "2k": { param: "resolution", value: "2K" },
    "4k": { param: "resolution", value: "4K" },
  },
  "google/nano-banana-2": {
    "1k": { param: "resolution", value: "1K" },
    "2k": { param: "resolution", value: "2K" },
    "4k": { param: "resolution", value: "4K" },
  },
  // Google Imagen 4: uses `image_size`
  "google/imagen-4": {
    "1k": { param: "image_size", value: "1K" },
    "2k": { param: "image_size", value: "2K" },
  },
  // Seedream 5 Lite also offers 3K, which has no canonical resolution tier.
  "bytedance/seedream-5-lite": {
    "2k": { param: "size", value: "2K" },
  },
  // ByteDance Seedream 4.5: uses `size`, max 4K
  "bytedance/seedream-4.5": {
    "2k": { param: "size", value: "2K" },
    "4k": { param: "size", value: "4K" },
  },
  // ByteDance Seedream 4: uses `size`, max 4K
  "bytedance/seedream-4": {
    "1k": { param: "size", value: "1K" },
    "2k": { param: "size", value: "2K" },
    "4k": { param: "size", value: "4K" },
  },
};

function applyResolution(
  input: Record<string, unknown>,
  model: string,
  resolution: string,
) {
  const entry = RESOLUTION_MAP[model]?.[resolution];
  if (entry) input[entry.param] = entry.value;
}

// These model schemas document an optional aspect_ratio and provider defaults.
const REPLICATE_PROVIDER_RATIO_MODELS = new Set([
  "google/imagen-4",
  "google/nano-banana-pro",
  "google/nano-banana-2",
  "google/nano-banana",
  "openai/gpt-image-1.5",
  "black-forest-labs/flux-kontext-pro",
  "black-forest-labs/flux-kontext-max",
  "bytedance/seedream-4",
  "bytedance/seedream-4.5",
  "bytedance/seedream-5-lite",
]);

const REPLICATE_IMAGE_CAPABILITIES: Record<string, ImageModelCapabilities> =
  Object.fromEntries(
    REPLICATE_IMAGE_MODELS.map((model) => {
      const textOnly = TEXT_ONLY_MODELS.has(model.id);
      const singleInput = SINGLE_IMAGE_INPUT_MODELS.has(model.id);
      const openAi = INPUT_IMAGES_MODELS.has(model.id);
      const resolutions = Object.keys(RESOLUTION_MAP[model.id] ?? {});
      return [
        model.id,
        {
          outputFormats: Object.keys(MODEL_OUTPUT_FORMATS[model.id] ?? {}),
          qualities: openAi ? (["auto", "low", "medium", "high"] as const) : [],
          resolutions,
          defaultResolution: resolutions.includes("2k") ? "2k" : resolutions[0],
          aspectRatios: MODEL_ASPECT_RATIOS[model.id],
          ...(REPLICATE_PROVIDER_RATIO_MODELS.has(model.id)
            ? { providerAspectRatio: "omit" as const }
            : {}),
          inputModes: textOnly
            ? (["text-to-image"] as const)
            : (["text-to-image", "image-to-image"] as const),
          ...(textOnly || singleInput || openAi
            ? { maxInputImages: textOnly ? 0 : singleInput ? 1 : 16 }
            : { maxInputImages: 14 }),
          maxOutputs: 1,
          ...(openAi
            ? {
                backgrounds: ["auto", "opaque", "transparent"],
                transparentBackground: true,
                supportsOutputCompression: true,
                moderationLevels: ["auto", "low"],
                inputFidelities: ["low", "high"],
              }
            : {}),
        },
      ];
    }),
  ) as Record<string, ImageModelCapabilities>;

// ── Provider implementation ──────────────────────────────────────────────

export class ReplicateImageProvider implements ImageProvider {
  readonly name = "replicate";
  readonly models = REPLICATE_IMAGE_MODELS.map((model) => ({
    ...model,
    ...(REPLICATE_IMAGE_CAPABILITIES[model.id]
      ? { imageCapabilities: REPLICATE_IMAGE_CAPABILITIES[model.id] }
      : {}),
    supportsOutputFormat: Boolean(
      REPLICATE_IMAGE_CAPABILITIES[model.id]?.outputFormats.length,
    ),
  }));
  private apiToken: string;

  constructor(apiToken: string) {
    this.apiToken = apiToken;
  }

  validateParams(params: ImageGenerateParams): void {
    const capabilities = REPLICATE_IMAGE_CAPABILITIES[params.model];
    if (!capabilities)
      throw new GenerationError(
        "replicate",
        "model_not_found",
        `Unknown Replicate image model: ${params.model}`,
      );
    assertCapabilities(capabilities, {
      ...params,
      aspectRatio: params.aspectRatioMode
        ? undefined
        : resolveImageOptions(params).aspectRatio,
    });
  }

  private buildInput(params: ImageGenerateParams) {
    this.validateParams(params);
    const options = resolveImageOptions(params);
    const { aspectRatio } = options;
    const { width, height } = RECRAFT_MODELS.has(params.model)
      ? aspectRatioToDimensions(aspectRatio, 1024)
      : getImageDimensions(params);

    const input: Record<string, unknown> = {
      prompt: params.prompt,
    };

    if (!params.aspectRatioMode) input.aspect_ratio = aspectRatio;

    if (params.inputImages?.length && !TEXT_ONLY_MODELS.has(params.model)) {
      if (SINGLE_IMAGE_INPUT_MODELS.has(params.model)) {
        input.input_image = params.inputImages[0];
      } else if (INPUT_IMAGES_MODELS.has(params.model)) {
        input.input_images = params.inputImages;
      } else {
        input.image_input = params.inputImages;
      }
    }

    // Semantic params → model-specific translation
    applyResolution(input, params.model, options.resolution);
    if (INPUT_IMAGES_MODELS.has(params.model)) {
      input.quality = options.quality;
      if (params.background !== undefined) input.background = params.background;
      if (params.moderation !== undefined) input.moderation = params.moderation;
      if (params.outputCompression !== undefined)
        input.output_compression = params.outputCompression;
      if (params.inputFidelity !== undefined)
        input.input_fidelity = params.inputFidelity;
    }
    const formats = MODEL_OUTPUT_FORMATS[params.model];
    if (
      formats &&
      params.outputFormat &&
      params.outputFormat !== "gif" &&
      params.outputFormat !== "svg"
    )
      input.output_format = formats[params.outputFormat];

    const mimeType =
      params.outputFormat === "jpg"
        ? "image/jpeg"
        : params.outputFormat === "webp"
          ? "image/webp"
          : "image/png";
    return { input, width, height, mimeType };
  }

  async cancelPrediction(id: string, signal?: AbortSignal): Promise<boolean> {
    const response = await fetch(
      `${REPLICATE_API_BASE}/predictions/${encodeURIComponent(id)}/cancel`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiToken}` },
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
          : AbortSignal.timeout(15_000),
      },
    );
    if (response.status >= 500 || response.status === 429)
      throw new Error("Replicate cancellation is temporarily unavailable.");
    return response.ok;
  }

  async createPrediction(
    params: ImageGenerateParams,
  ): Promise<AsyncImagePrediction> {
    const { input } = this.buildInput(params);
    let response: Response;
    try {
      response = await fetch(
        `${REPLICATE_API_BASE}/models/${params.model}/predictions`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ input }),
          signal: params.signal
            ? AbortSignal.any([params.signal, AbortSignal.timeout(30_000)])
            : AbortSignal.timeout(30_000),
        },
      );
    } catch (error) {
      throw new GenerationError(
        "replicate",
        "provider_submit_failed",
        `Replicate prediction request failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      throw new GenerationError(
        "replicate",
        "provider_submit_failed",
        `Replicate API error ${response.status}: ${(errorBody as { detail?: string })?.detail ?? "Unknown error"}`,
      );
    }

    return parsePrediction(await response.json());
  }

  async getPrediction(
    predictionId: string,
    signal?: AbortSignal,
  ): Promise<AsyncImagePrediction> {
    let response: Response;
    try {
      response = await fetch(
        `${REPLICATE_API_BASE}/predictions/${encodeURIComponent(predictionId)}`,
        {
          headers: { Authorization: `Bearer ${this.apiToken}` },
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
            : AbortSignal.timeout(10_000),
        },
      );
    } catch (error) {
      throw new GenerationError(
        "replicate",
        "provider_query_network_error",
        `Replicate prediction query failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      const retryable = response.status === 429 || response.status >= 500;
      throw new GenerationError(
        "replicate",
        retryable ? "provider_query_unavailable" : "provider_query_failed",
        `Replicate prediction query returned ${response.status}: ${(errorBody as { detail?: string })?.detail ?? "Unknown error"}`,
      );
    }

    return parsePrediction(await response.json());
  }

  async generate(params: ImageGenerateParams): Promise<GeneratedImage> {
    const { width, height, mimeType } = this.buildInput(params);
    let prediction = await this.createPrediction(params);
    const deadline = Date.now() + MAX_PREDICTION_WAIT_MS;

    while (true) {
      if (prediction.status === "succeeded") {
        const url = getPredictionOutputUrl(prediction.output);
        if (!url) {
          throw new GenerationError(
            "replicate",
            "provider_generation_failed",
            "Replicate reported success without an output URL",
          );
        }
        return { url, mimeType, width, height };
      }
      if (prediction.status === "failed" || prediction.status === "canceled") {
        throw new GenerationError(
          "replicate",
          "provider_generation_failed",
          prediction.error ?? `Replicate prediction ${prediction.status}`,
        );
      }
      if (Date.now() >= deadline) {
        throw new GenerationError(
          "replicate",
          "provider_timeout",
          "Replicate prediction did not finish within 30 minutes",
        );
      }

      await delay(PREDICTION_POLL_INTERVAL_MS);
      try {
        prediction = await this.getPrediction(prediction.id);
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (
          code !== "provider_query_network_error" &&
          code !== "provider_query_unavailable"
        ) {
          throw error;
        }
      }
    }
  }
}

function parsePrediction(value: unknown): AsyncImagePrediction {
  if (!value || typeof value !== "object") {
    throw new GenerationError(
      "replicate",
      "provider_query_failed",
      "Replicate returned an invalid prediction",
    );
  }
  const data = value as Record<string, unknown>;
  if (typeof data.id !== "string" || typeof data.status !== "string") {
    throw new GenerationError(
      "replicate",
      "provider_query_failed",
      "Replicate prediction is missing its ID or status",
    );
  }
  const status = data.status === "aborted" ? "canceled" : data.status;
  if (
    !["starting", "processing", "succeeded", "failed", "canceled"].includes(
      status,
    )
  ) {
    throw new GenerationError(
      "replicate",
      "provider_query_failed",
      `Replicate returned an unsupported prediction status: ${status}`,
    );
  }
  return {
    id: data.id,
    status: status as AsyncImagePrediction["status"],
    ...(typeof data.output === "string" || Array.isArray(data.output)
      ? { output: data.output as string | string[] }
      : {}),
    ...(typeof data.error === "string" ? { error: data.error } : {}),
  };
}

export function getPredictionOutputUrl(
  output: AsyncImagePrediction["output"],
): string | undefined {
  const value = Array.isArray(output) ? output[0] : output;
  return typeof value === "string" && value ? value : undefined;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

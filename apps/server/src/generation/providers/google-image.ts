import { GoogleGenAI, type HttpOptions, ThinkingLevel } from "@google/genai";
import {
  calculateGeminiImageSize,
  getGeminiImageCapabilities,
  isGeminiNanoBanana3,
  isGeminiNanoBanana21,
  resolveGeminiImageOptions,
} from "@loomic/shared";
import { z } from "zod";

import { detectImageMimeType } from "../../lib/file-validation.js";
import { sanitizeSvg } from "../../lib/svg-sanitizer.js";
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

const PROVIDER_NAME = "google";
const NANO_BANANA_PRO = "gemini-3-pro-image";
const SVG_MIME = "image/svg+xml";
const IMAGE_SIGNATURE_BYTES = 4096;
const IMAGE_MODES = ["text-to-image", "image-to-image"] as const;
const ICON_GOOGLE =
  "https://tjzk.replicate.delivery/models_organizations_avatar/27e1e3fe-f766-4748-83b3-777bc282d8dd/1342004.png";

/**
 * Maps our internal model IDs (with `google-official/` prefix) to the
 * actual Gemini API model name. The prefix avoids collision with
 * Replicate-hosted `google/*` models.
 */
const MODEL_MAP: Record<string, string> = {
  "google-official/gemini-nano-banana-2.1": "gemini-nano-banana-2.1",
  "google-official/gemini-2.5-flash-image": "gemini-2.5-flash-image",
  "google-official/gemini-3.1-flash-image-preview":
    "gemini-3.1-flash-image-preview",
  // Keep the catalog ID after Google retired the upstream preview.
  "google-official/gemini-3-pro-image-preview": NANO_BANANA_PRO,
};

const INTERACTIONS_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/tiff",
  "image/bmp",
  "image/heif",
  "image/heic",
] as const;
const GENERATE_CONTENT_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "image/heif",
];

// GenAI 1.x returns raw JSON but types the retired `outputs` response.
const interactionStepsSchema = z.object({
  steps: z.array(
    z.object({ type: z.string(), content: z.array(z.unknown()).optional() }),
  ),
});
const interactionImageSchema = z.object({
  type: z.literal("image"),
  data: z.string().min(1),
  mime_type: z.string().optional(),
});

const GOOGLE_IMAGE_MODELS: readonly ModelInfo[] = [
  {
    id: "google-official/gemini-nano-banana-2.1",
    displayName: "Nano Banana 2.1",
    description:
      "Google Gemini image generation and editing. Supports 1K, 2K, and 4K, up to 14 reference images, and configurable thinking levels.",
    iconUrl: ICON_GOOGLE,
  },
  {
    id: "google-official/gemini-3-pro-image-preview",
    displayName: "Nano Banana Pro",
    description:
      "Google Gemini 3 Pro image generation & editing. Image input: up to 14 images. Up to 4K resolution. Best quality with advanced reasoning.",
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
    this.modelMap = options.modelMap ?? MODEL_MAP;
    this.apiKey = apiKey;
    const httpOptions: HttpOptions = {
      apiVersion: "v1beta",
      timeout: 30 * 60 * 1000,
      retryOptions: { attempts: 1 },
      ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
    };
    this.client = new GoogleGenAI({ apiKey, httpOptions });
    this.models = (options.models ?? GOOGLE_IMAGE_MODELS).map((model) => {
      const nativeModel =
        model.capabilityModel ??
        this.modelMap[model.id] ??
        model.model ??
        model.id;
      const capabilities = getGeminiImageCapabilities(nativeModel);
      const advanced =
        this.name !== PROVIDER_NAME && isGeminiNanoBanana3(nativeModel);
      return {
        ...model,
        optionsProvider: "gemini",
        imageCapabilities: {
          outputFormats: advanced ? ["png", "svg"] : ["png"],
          ...(advanced
            ? {
                backgrounds: ["auto", "opaque", "transparent"] as const,
                transparentBackground: true,
                svg: { modes: IMAGE_MODES, reasoningEfforts: [] },
                nativeUpscale: true,
              }
            : {}),
          qualities: [],
          resolutions: capabilities.resolutions,
          ...(capabilities.defaultResolution
            ? { defaultResolution: capabilities.defaultResolution }
            : {}),
          inputModes: IMAGE_MODES,
          requestFields: [
            ...(model.protocol === "gemini" ? ["contents"] : []),
            "aspectRatio",
            ...(capabilities.supportsImageSize ? ["imageSize"] : []),
            ...(capabilities.thinkingLevels ? ["thinkingLevel"] : []),
            ...(advanced ? ["background", "task"] : []),
          ],
          ...(this.getApiModel(model.id)
            ? { providerAspectRatio: "omit" as const }
            : {}),
          aspectRatios: Object.values(capabilities.ratios),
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
  }

  private getApiModel(id: string): string | undefined {
    return this.modelMap[id] ?? (this.name === PROVIDER_NAME ? undefined : id);
  }

  validateParams(params: ImageGenerateParams): void {
    const caps = this.models.find(
      (item) => item.id === params.model,
    )?.imageCapabilities;
    if (
      params.task === "upscale" &&
      caps?.nativeUpscale &&
      (!params.inputImages?.length ||
        params.inputImages.length > (caps.maxInputImages ?? 0))
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        `Gemini upscale requires 1 to ${caps.maxInputImages} input images.`,
      );
    assertCapabilities(caps, params);
    if (
      !caps &&
      (params.background !== undefined || params.outputFormat === "svg")
    )
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "This Gemini route does not support background or SVG output.",
      );
    const model =
      this.models.find((item) => item.id === params.model)?.capabilityModel ??
      this.modelMap[params.model] ??
      params.model;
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
    const apiModel = this.getApiModel(params.model);
    if (!apiModel) {
      throw new GenerationError(
        this.name,
        "model_not_found",
        `Unknown Google image model: ${params.model}`,
      );
    }

    this.validateParams(params);
    const ruleModel =
      this.models.find((item) => item.id === params.model)?.capabilityModel ??
      apiModel;
    const options = resolveGeminiImageOptions({ ...params, model: ruleModel });
    const upscale = options.task === "upscale";
    const svg = options.outputFormat === "svg";
    const aspectRatio = options.aspectRatio;
    const imageSize =
      options.resolution === "auto" ||
      !getGeminiImageCapabilities(ruleModel).supportsImageSize
        ? undefined
        : options.resolution === "0.5k"
          ? "512"
          : options.resolution.toUpperCase();

    const isPro = apiModel === NANO_BANANA_PRO;
    const useInteractions =
      this.name === PROVIDER_NAME && (isGeminiNanoBanana21(ruleModel) || isPro);
    if (!useInteractions) params.signal?.throwIfAborted();
    const images = await Promise.all(
      (params.inputImages ?? []).map((url) =>
        fetchAsBase64(
          this.name,
          useInteractions
            ? url
            : url.replace(/^(data:[^;,]+)(?:;[^;,]+)+(?=;base64,)/i, "$1"),
          params.signal,
        ),
      ),
    );
    const interactionInput = useInteractions
      ? [
          { type: "text" as const, text: params.prompt },
          ...images.map((img) => {
            const imageMimeType = INTERACTIONS_IMAGE_MIME_TYPES.find(
              (mimeType) =>
                mimeType === img.mimeType.split(";")[0]?.trim().toLowerCase(),
            );
            if (!imageMimeType)
              throw new GenerationError(
                this.name,
                "unsupported_input",
                `Gemini Interactions does not support input image MIME type ${img.mimeType}.`,
              );
            return {
              type: "image" as const,
              mime_type: imageMimeType,
              data: img.data,
            };
          }),
        ]
      : undefined;

    structuredLogger.debug("gemini_image_request", {
      provider: this.name,
      apiModel,
      apiMode: useInteractions ? "interactions" : "generateContent",
      aspectRatioMode: params.aspectRatioMode ?? null,
      hasAspectRatio: !params.aspectRatioMode && !upscale,
      imageSize: imageSize ?? null,
      inputImageCount: images.length,
      ...(upscale ? { task: "UPSCALE" } : svg ? { task: "SVG_LAYERING" } : {}),
    });
    let inlineData: { data?: string; mimeType?: string } | undefined;
    try {
      if (interactionInput) {
        const interaction = await this.client.interactions.create(
          {
            model: apiModel,
            input: interactionInput,
            // Keep migrated Pro calls stateless.
            ...(isPro ? { store: false } : {}),
            response_format: {
              type: "image",
              ...(!params.aspectRatioMode ? { aspect_ratio: aspectRatio } : {}),
              ...(imageSize ? { image_size: imageSize } : {}),
            },
            ...(options.thinkingLevel
              ? { generation_config: { thinking_level: options.thinkingLevel } }
              : {}),
          },
          { headers: { "Api-Revision": "2026-05-20" } },
        );
        const { data: response } =
          interactionStepsSchema.safeParse(interaction);
        const image = response?.steps
          .flatMap((step) =>
            step.type === "model_output" ? (step.content ?? []) : [],
          )
          .map((content) => interactionImageSchema.safeParse(content).data)
          .find((content) => content !== undefined);
        inlineData = image?.data
          ? {
              data: image.data,
              ...(image.mime_type ? { mimeType: image.mime_type } : {}),
            }
          : undefined;
      } else {
        params.signal?.throwIfAborted();
        const parts = await Promise.all(
          images.map(async ({ mimeType, data }) => {
            const normalized = normalizeMimeType(mimeType);
            const prefix = Buffer.from(
              data.slice(0, Math.ceil(IMAGE_SIGNATURE_BYTES / 3) * 4),
              "base64",
            ).subarray(0, IMAGE_SIGNATURE_BYTES);
            if (
              !GENERATE_CONTENT_IMAGE_MIME_TYPES.includes(normalized) ||
              (await detectImageMimeType(
                prefix,
                GENERATE_CONTENT_IMAGE_MIME_TYPES,
              )) !== normalized
            )
              throw new GenerationError(
                this.name,
                "unsupported_input",
                "Gemini generateContent requires a supported raster image with a matching MIME type.",
              );
            return { inlineData: { mimeType: normalized, data } };
          }),
        );
        params.signal?.throwIfAborted();
        const sendAspectRatio = !upscale && !params.aspectRatioMode;
        const imageConfigExtensions = {
          ...(upscale
            ? { task: "UPSCALE" }
            : svg
              ? { task: "SVG_LAYERING" }
              : {}),
          ...(!svg && options.background
            ? { background: options.background.toUpperCase() }
            : {}),
        };
        const response = await this.client.models.generateContent({
          model: apiModel,
          contents: [
            {
              role: "user",
              parts: upscale ? parts : [{ text: params.prompt }, ...parts],
            },
          ],
          config: {
            responseModalities: svg ? ["TEXT", "IMAGE"] : ["IMAGE"],
            ...(params.signal ? { abortSignal: params.signal } : {}),
            ...(Object.keys(imageConfigExtensions).length
              ? {
                  httpOptions: {
                    extraBody: {
                      generationConfig: { imageConfig: imageConfigExtensions },
                    },
                  },
                }
              : {}),
            ...(sendAspectRatio || imageSize
              ? {
                  imageConfig: {
                    ...(sendAspectRatio ? { aspectRatio } : {}),
                    ...(imageSize ? { imageSize } : {}),
                  },
                }
              : {}),
            ...(!upscale && options.thinkingLevel
              ? {
                  thinkingConfig: {
                    thinkingLevel:
                      options.thinkingLevel === "high"
                        ? ThinkingLevel.HIGH
                        : options.thinkingLevel === "medium"
                          ? ThinkingLevel.MEDIUM
                          : ThinkingLevel.MINIMAL,
                  },
                }
              : {}),
          },
        });
        params.signal?.throwIfAborted();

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

        const outputParts = candidate?.content?.parts?.filter(
          (part) => !part.thought,
        );
        inlineData = outputParts?.find((part) => {
          if (!part.inlineData?.data) return false;
          const mime = normalizeMimeType(
            part.inlineData.mimeType ?? "image/png",
          );
          return svg
            ? mime === SVG_MIME
            : mime !== SVG_MIME && mime.startsWith("image/");
        })?.inlineData;
        if (svg) {
          let data = inlineData?.data;
          for (const part of outputParts ?? []) {
            if (data) break;
            data = svgTextAsBase64(part.text);
          }
          if (!data)
            throw new GenerationError(
              this.name,
              "invalid_output",
              "Gemini SVG_LAYERING 未返回 image/svg+xml 内容。",
            );
          inlineData = { data, mimeType: SVG_MIME };
        }
      }
    } catch (err) {
      if (!useInteractions) params.signal?.throwIfAborted();
      if (err instanceof GenerationError) throw err;
      throw new GenerationError(
        this.name,
        "api_error",
        formatGeminiError(err, this.apiKey),
      );
    }

    if (!inlineData?.data) {
      throw new GenerationError(
        this.name,
        "no_output",
        "Gemini returned no image data in response",
      );
    }

    const mimeType = normalizeMimeType(inlineData.mimeType ?? "image/png");
    const dataUri = `data:${mimeType};base64,${inlineData.data}`;
    const { width, height } = calculateGeminiImageSize({
      ...params,
      model: ruleModel,
    });

    return { url: dataUri, mimeType, width, height };
  }
}

function normalizeMimeType(mimeType: string): string {
  return mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
}

function svgTextAsBase64(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const source = text
    .trim()
    .replace(/^```(?:svg|xml)?\s*\n([\s\S]*?)\n```$/i, "$1")
    .trimStart()
    .replace(/^<\?xml\s[^?]*\?>/, "")
    .trim();
  if (!/^<svg(?=[\s>])[\s\S]*<\/svg>$/.test(source)) return undefined;
  try {
    return sanitizeSvg(source).toString("base64");
  } catch {
    return undefined;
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

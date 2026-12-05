import {
  type OpenAIImagesGenerationsRequest,
  UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO,
  calculateOpenAIImageSize,
  getOpenAIImageCapabilities,
  imageModelSupportsAspectRatio,
  isLayerDecompositionOnlyModel,
  resolveOpenAIImageOptions,
} from "@loomic/shared";
import { fileTypeFromBuffer } from "file-type";
import OpenAI, { toFile } from "openai";

import { structuredLogger } from "../../utils/structured-logger.js";
import { imageOutputOptionsSchema } from "../image-options.js";
import type {
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
  ModelInfo,
} from "../types.js";
import { GenerationError, downloadImageBuffer } from "../utils.js";
import {
  type LayerDecompositionProviderParams,
  requestLayerDecomposition,
} from "./layer-decomposition.js";
import { validateOpenAIGifSize } from "./openai-image-options.js";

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
    this.models = (options?.models ?? []).map((model) => {
      const capabilityModel =
        model.capabilityModel ??
        options?.modelMap?.[model.id] ??
        model.model ??
        model.id;
      const capabilities = getOpenAIImageCapabilities(capabilityModel);
      const isImagesProtocol =
        model.protocol === "openai-image" || model.protocol === undefined;
      const supportsEditMask =
        isImagesProtocol &&
        capabilities.imageCapabilities.supportsEditMask === true;
      const inputModes = isImagesProtocol
        ? capabilities.imageCapabilities.inputModes
        : capabilities.imageCapabilities.inputModes.filter(
            (mode) => mode !== "image-to-image",
          );
      const maxInputImages = isImagesProtocol
        ? capabilities.imageCapabilities.maxInputImages
        : 0;
      const providerAspectRatio =
        (model.protocol === "openai-image" || model.protocol === undefined) &&
        (capabilities.imageInputTransport === "generations-json" ||
          imageModelSupportsAspectRatio(capabilities.imageCapabilities))
          ? capabilities.supportsAspectRatio
            ? "aspect-ratio-auto"
            : capabilities.imageInputTransport === "generations-json"
              ? "size-auto-with-resolution"
              : "size-auto"
          : undefined;
      const {
        supportsEditMask: _mask,
        layerDecomposition,
        ...baseCapabilities
      } = capabilities.imageCapabilities;
      const supportsImageEdit =
        model.protocol === "openai-image" &&
        inputModes.includes("image-to-image");
      return {
        ...model,
        ...(capabilities.supportsOutputFormat
          ? { supportsOutputFormat: true }
          : {}),
        ...(capabilities.supportsOutputFormat ||
        capabilities.supportsAspectRatio
          ? { optionsProvider: "openai" }
          : {}),
        ...(capabilities.supportsGifAnimation
          ? { supportsGifAnimation: true }
          : {}),
        ...(capabilities.supportsSvgOutput ? { supportsSvgOutput: true } : {}),
        imageCapabilities: {
          ...baseCapabilities,
          ...(model.protocol === "openai-image" && layerDecomposition
            ? { layerDecomposition }
            : {}),
          inputModes,
          maxInputImages,
          ...(supportsEditMask ? { supportsEditMask: true } : {}),
          ...(supportsImageEdit
            ? {
                requestFields: [
                  ...(baseCapabilities.requestFields ?? []),
                  ...(() => {
                    const field =
                      capabilities.imageInputTransport === "generations-json"
                        ? "image"
                        : "image[]";
                    return baseCapabilities.requestFields?.includes(field)
                      ? []
                      : [field];
                  })(),
                  ...(supportsEditMask ? ["mask"] : []),
                ],
              }
            : {}),
          ...(providerAspectRatio ? { providerAspectRatio } : {}),
        },
      };
    });
    this.modelMap = options?.modelMap ?? {};
    this.apiKey = apiKey;
    this.client = new OpenAI({
      apiKey,
      maxRetries: 0,
      timeout: 30 * 60 * 1000,
      ...(baseURL ? { baseURL: normalizeOpenAIImageBaseURL(baseURL) } : {}),
      ...(options?.fetch ? { fetch: options.fetch } : {}),
    });
  }

  async decomposeLayers(params: LayerDecompositionProviderParams) {
    const entry = this.models.find(({ id }) => id === params.model);
    const mode = entry?.imageCapabilities?.layerDecomposition;
    if (entry?.protocol !== "openai-image" || !mode)
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "所选接口不支持拆图层。",
      );
    return requestLayerDecomposition(
      this.client,
      this.name,
      mode,
      {
        model: this.modelMap[params.model] ?? entry.model ?? params.model,
        image: await normalizeSeedreamInputImage(params.image, this.name),
        prompt: params.prompt,
      },
      (error) => formatOpenAIError(error, this.apiKey),
    );
  }

  validateParams(initialParams: ImageGenerateParams): void {
    const params = {
      ...initialParams,
      ...imageOutputOptionsSchema.parse(initialParams),
    };
    const mappedModel = this.modelMap[params.model];
    const model = mappedModel ?? params.model;
    const entry = this.models.find(({ id }) => id === params.model);
    const ruleModel =
      entry?.capabilityModel ?? mappedModel ?? entry?.model ?? params.model;
    const capabilities = getOpenAIImageCapabilities(ruleModel);
    if (isLayerDecompositionOnlyModel(capabilities.imageCapabilities))
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "该模型仅支持拆图层。",
      );
    if (params.editMask) {
      if (
        capabilities.imageCapabilities.supportsEditMask !== true ||
        (entry?.protocol !== undefined && entry.protocol !== "openai-image")
      )
        throw new GenerationError(
          this.name,
          "unsupported_option",
          "This OpenAI model does not support edit masks.",
        );
      if (params.outputFormat === "gif" || params.outputFormat === "svg")
        throw new GenerationError(
          this.name,
          "unsupported_format",
          "OpenAI mask editing requires static images.",
        );
      if (!params.inputImages?.length)
        throw new GenerationError(
          this.name,
          "invalid_input",
          "OpenAI mask editing requires an input image.",
        );
    }
    const providerAspectRatio = entry?.imageCapabilities?.providerAspectRatio;
    const inputFidelity = params.inputFidelity;
    if (params.aspectRatioMode && !providerAspectRatio)
      throw new GenerationError(
        this.name,
        "unsupported_option",
        UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO,
      );
    const hasOutputOptions = Boolean(
      params.outputFormat ||
        (params.n !== undefined &&
          !(capabilities.supportsAspectRatio && params.n === 1)) ||
        params.background ||
        params.outputCompression !== undefined ||
        params.complexity ||
        params.moderation ||
        params.frameCount !== undefined ||
        params.frameDurationMs !== undefined ||
        params.svg,
    );
    if (hasOutputOptions && !capabilities.supportsOutputFormat) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `Image output options are not enabled for ${model}.`,
      );
    }
    if (params.outputFormat === "gif" && !capabilities.supportsGifAnimation) {
      throw new GenerationError(
        this.name,
        "unsupported_format",
        `GIF animation is not enabled for ${model}.`,
      );
    }
    if (params.outputFormat === "svg" && !capabilities.supportsSvgOutput) {
      throw new GenerationError(
        this.name,
        "unsupported_format",
        `SVG output is not enabled for ${model}.`,
      );
    }
    if (params.quality !== undefined && !capabilities.supportsQuality) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "此模型不支持 quality 参数。",
      );
    }
    if (
      params.background !== undefined &&
      !capabilities.imageCapabilities.backgrounds?.includes(params.background)
    ) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `此模型不支持 background=${params.background}。`,
      );
    }
    if (
      params.outputCompression !== undefined &&
      capabilities.imageCapabilities.supportsOutputCompression !== true
    ) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "此模型不支持 outputCompression 参数。",
      );
    }
    if (
      params.moderation !== undefined &&
      !capabilities.imageCapabilities.moderationLevels?.includes(
        params.moderation,
      )
    ) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "此模型不支持 moderation 参数。",
      );
    }
    if (
      params.outputFormat &&
      !capabilities.imageCapabilities.outputFormats.includes(
        params.outputFormat,
      )
    )
      throw new GenerationError(
        this.name,
        "unsupported_format",
        `${params.outputFormat} output is not supported for ${model}.`,
      );
    if (params.outputFormat === "gif" && params.inputImages?.length) {
      throw new GenerationError(
        this.name,
        "unsupported_format",
        "OpenAI GIF generation currently supports text input only.",
      );
    }
    const outputCount = params.n ?? 1;
    if (
      !Number.isInteger(outputCount) ||
      outputCount < 1 ||
      outputCount > capabilities.imageCapabilities.maxOutputs
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        `This model supports ${capabilities.imageCapabilities.maxOutputs} output image(s).`,
      );
    if (
      (params.outputFormat === "svg" || params.outputFormat === "gif") &&
      outputCount !== 1
    )
      throw new GenerationError(
        this.name,
        "unsupported_option",
        "SVG and GIF output require n=1.",
      );
    if (params.complexity && !capabilities.supportsComplexity) {
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `Image complexity is not enabled for ${model}.`,
      );
    }
    if (params.outputFormat === "svg") {
      const mode = params.inputImages?.length
        ? "image-to-image"
        : "text-to-image";
      const svg = capabilities.imageCapabilities.svg;
      if (!svg?.modes.includes(mode))
        throw new GenerationError(
          this.name,
          "unsupported_format",
          `SVG output does not support ${mode} for ${model}.`,
        );
      if (svg.modelRequired && !params.svg?.model)
        throw new GenerationError(
          this.name,
          "unsupported_option",
          `SVG output requires an author model for ${model}.`,
        );
      if (
        params.svg?.reasoning?.effort &&
        !svg.reasoningEfforts.includes(params.svg.reasoning.effort)
      )
        throw new GenerationError(
          this.name,
          "unsupported_option",
          `SVG reasoning effort is not supported for ${model}.`,
        );
    }
    if (
      inputFidelity &&
      (!params.inputImages?.length ||
        !capabilities.inputFidelities.includes(inputFidelity))
    )
      throw new GenerationError(
        this.name,
        "unsupported_option",
        `input_fidelity is not supported for ${ruleModel} in this mode.`,
      );
    const maxInputImages =
      entry?.imageCapabilities?.maxInputImages ??
      capabilities.imageCapabilities.maxInputImages;
    if (
      maxInputImages !== undefined &&
      (params.inputImages?.length ?? 0) > maxInputImages
    )
      throw new GenerationError(
        this.name,
        "invalid_input",
        maxInputImages === 0
          ? "当前协议不支持参考图输入。"
          : `此模型最多支持 ${maxInputImages} 张参考图。`,
      );
    try {
      const sizing = {
        ...params,
        model: ruleModel,
        ...(params.aspectRatioMode && providerAspectRatio === "size-auto"
          ? { resolution: "auto" }
          : {}),
      };
      calculateOpenAIImageSize(sizing);
      validateOpenAIGifSize(sizing, this.name);
    } catch (error) {
      if (error instanceof GenerationError) throw error;
      throw new GenerationError(
        this.name,
        "invalid_input",
        error instanceof Error
          ? error.message
          : "Invalid OpenAI image options.",
      );
    }
  }

  async generate(initialParams: ImageGenerateParams): Promise<GeneratedImage> {
    const params = {
      ...initialParams,
      ...imageOutputOptionsSchema.parse(initialParams),
    };
    const mappedModel = this.modelMap[params.model];
    const model = mappedModel ?? params.model;
    const entry = this.models.find(({ id }) => id === params.model);
    const ruleModel =
      entry?.capabilityModel ?? mappedModel ?? entry?.model ?? params.model;
    const providerAspectRatio = entry?.imageCapabilities?.providerAspectRatio;
    this.validateParams(params);
    const capabilities = getOpenAIImageCapabilities(ruleModel);
    const options = resolveOpenAIImageOptions({ ...params, model: ruleModel });
    const { width, height, size } = calculateOpenAIImageSize({
      ...params,
      model: ruleModel,
      ...(params.aspectRatioMode && providerAspectRatio === "size-auto"
        ? { resolution: "auto" }
        : {}),
    });
    const inputFidelity = params.inputFidelity;
    const nanoFields = capabilities.imageCapabilities.requestFields;
    const nanoRequestOptions = {
      aspect_ratio:
        params.aspectRatioMode && providerAspectRatio === "aspect-ratio-auto"
          ? "auto"
          : options.aspectRatio,
      ...(nanoFields?.includes("quality") ? { quality: options.quality } : {}),
      ...(nanoFields?.includes("image_size") && options.resolution !== "auto"
        ? { image_size: options.resolution.toUpperCase() }
        : {}),
    };
    if (params.outputFormat === "gif") {
      structuredLogger.info("openai_gif_generation", {
        provider: this.name,
        model: params.model,
        frameCount: params.frameCount,
        frameDurationMs: params.frameDurationMs,
      });
    }

    try {
      if (capabilities.imageInputTransport === "generations-json") {
        structuredLogger.info("openai_image_generation", {
          provider: this.name,
          model: params.model,
          inputImageCount: params.inputImages?.length ?? 0,
          size,
        });
        const generateParams = {
          model,
          prompt: params.prompt,
          ...(params.inputImages?.length
            ? {
                image: await Promise.all(
                  params.inputImages.map((image) =>
                    normalizeSeedreamInputImage(image, this.name),
                  ),
                ),
              }
            : {}),
          ...(size !== "auto" ? { size } : {}),
          ...getOpenAIImageRequestOptions(params, ruleModel),
        };
        const response = await this.client.images.generate(
          generateParams as unknown as Parameters<
            typeof this.client.images.generate
          >[0],
        );
        const output = "data" in response ? response.data?.[0] : undefined;
        const mimeType = getOutputMimeType(
          params.outputFormat ??
            (params.background === "transparent" ? "png" : undefined),
        );
        if (output?.url) return { url: output.url, mimeType, width, height };
        if (output?.b64_json) {
          return {
            url: `data:${mimeType};base64,${output.b64_json}`,
            mimeType,
            width,
            height,
          };
        }
        throw new GenerationError(
          this.name,
          "no_output",
          "OpenAI returned no image URL or base64 image data",
        );
      }

      // Internal routing: use images.edit() when inputImages provided
      if (params.inputImages?.length) {
        structuredLogger.info("openai_image_edit_mode", {
          provider: this.name,
        });

        const images = await Promise.all(
          params.inputImages.map(async (imageUrl, index) => {
            const buffer = await downloadImageBuffer(
              imageUrl,
              `${this.name}: failed to download input image for editing`,
            );
            const detected = await fileTypeFromBuffer(buffer);
            const mime =
              detected?.mime ??
              /^data:([^;]+);base64,/.exec(imageUrl)?.[1] ??
              "application/octet-stream";
            return toFile(
              buffer,
              `input-${index}.${detected?.ext ?? mime.split("/")[1] ?? "bin"}`,
              { type: mime },
            );
          }),
        );

        const editParams = {
          image: images,
          ...(params.editMask
            ? {
                mask: await toFile(params.editMask, "mask.png", {
                  type: "image/png",
                }),
              }
            : {}),
          prompt: params.prompt,
          model,
          ...(capabilities.supportsAspectRatio
            ? nanoRequestOptions
            : {
                size: size as "1024x1024",
                quality: options.quality,
              }),
          n: params.n ?? 1,
          ...getOpenAIImageRequestOptions(params, ruleModel),
          ...(inputFidelity ? { input_fidelity: inputFidelity } : {}),
        };
        const response = await this.client.images.edit(
          editParams as unknown as Parameters<
            typeof this.client.images.edit
          >[0],
        );

        const output = "data" in response ? response.data?.[0] : undefined;
        const mimeType = getOutputMimeType(params.outputFormat);
        if (output?.b64_json) {
          return {
            url: `data:${mimeType};base64,${output.b64_json}`,
            mimeType,
            width,
            height,
          };
        }
        if (output?.url) {
          return { url: output.url, mimeType, width, height };
        }

        throw new GenerationError(
          this.name,
          "no_output",
          "OpenAI edit API returned no image data",
        );
      }

      // Text-to-image path: use images.generate()
      const generateParams = {
        model,
        prompt: params.prompt,
        ...(capabilities.supportsAspectRatio
          ? nanoRequestOptions
          : {
              size: size as "1024x1024",
              quality: options.quality,
            }),
        n: params.n ?? 1,
        ...getOpenAIImageRequestOptions(params, ruleModel),
      };
      const response = await this.client.images.generate(
        generateParams as unknown as Parameters<
          typeof this.client.images.generate
        >[0],
      );

      const output = "data" in response ? response.data?.[0] : undefined;
      const mimeType = getOutputMimeType(params.outputFormat);
      if (output?.url) {
        return { url: output.url, mimeType, width, height };
      }

      // OpenAI-compatible gateways may return base64 instead of a hosted URL.
      if (output?.b64_json) {
        return {
          url: `data:${mimeType};base64,${output.b64_json}`,
          mimeType,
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

function normalizeOpenAIImageBaseURL(baseURL: string): string {
  const trimmed = baseURL.replace(/\/+$/, "");
  return /\/(?:api\/)?v\d+(?:beta\d*)?$/i.test(trimmed)
    ? trimmed
    : `${trimmed}/v1`;
}

export async function normalizeSeedreamInputImage(
  imageUrl: string,
  providerName: string,
): Promise<string> {
  let buffer: Buffer;
  let declaredMime: string | undefined;
  if (/^data:/i.test(imageUrl)) {
    const match = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(
      imageUrl,
    );
    if (!match || !match[1] || !match[2] || match[2].length % 4 === 1)
      throw new GenerationError(
        providerName,
        "invalid_input",
        "Invalid Seedream input image data URI.",
      );
    buffer = Buffer.from(match[2], "base64");
    if (!buffer.length || buffer.toString("base64") !== match[2])
      throw new GenerationError(
        providerName,
        "invalid_input",
        "Invalid Seedream input image base64 data.",
      );
    declaredMime = match[1];
  } else {
    buffer = await downloadImageBuffer(
      imageUrl,
      `${providerName}: failed to download input image for Seedream`,
    );
  }
  const detected = await fileTypeFromBuffer(buffer);
  const detectedMime = detected?.mime?.toLowerCase();
  const declared = declaredMime?.toLowerCase();
  if (detectedMime && !detectedMime.startsWith("image/"))
    throw new GenerationError(
      providerName,
      "invalid_input",
      "Seedream input must be a valid image.",
    );
  const mime =
    detectedMime ?? (declared?.startsWith("image/") ? declared : undefined);
  if (!mime)
    throw new GenerationError(
      providerName,
      "invalid_input",
      "Seedream input must be a valid image.",
    );
  const normalizedMime = mime === "image/jpg" ? "image/jpeg" : mime;
  return `data:${normalizedMime};base64,${buffer.toString("base64")}`;
}

function getOpenAIImageRequestOptions(
  params: ImageGenerateParams,
  model: string,
): Partial<OpenAIImagesGenerationsRequest> {
  const capabilities = getOpenAIImageCapabilities(model);
  if (!capabilities.supportsOutputFormat) return {};
  const format =
    params.outputFormat ??
    (params.background === "transparent" &&
    capabilities.imageCapabilities.outputFormats.includes("png")
      ? "png"
      : undefined);
  const outputFormat = format === "jpg" ? "jpeg" : format;
  return {
    ...(params.n !== undefined ? { n: params.n } : {}),
    ...(outputFormat && capabilities.imageCapabilities.outputFormats.length
      ? { output_format: outputFormat }
      : {}),
    ...(params.background &&
    capabilities.imageCapabilities.backgrounds?.includes(params.background)
      ? { background: params.background }
      : {}),
    ...(params.outputCompression !== undefined &&
    capabilities.imageCapabilities.supportsOutputCompression
      ? { output_compression: params.outputCompression }
      : {}),
    ...(params.complexity && capabilities.supportsComplexity
      ? { complexity: params.complexity }
      : {}),
    ...(params.moderation &&
    capabilities.imageCapabilities.moderationLevels?.includes(params.moderation)
      ? { moderation: params.moderation }
      : {}),
    ...(format === "gif" && params.frameCount !== undefined
      ? { frame_count: params.frameCount }
      : {}),
    ...(format === "gif" && params.frameDurationMs !== undefined
      ? { frame_duration_ms: params.frameDurationMs }
      : {}),
    ...(format === "svg" && params.svg
      ? {
          svg: {
            ...(params.svg.model ? { model: params.svg.model } : {}),
            ...(params.svg.reasoning?.effort
              ? { reasoning: { effort: params.svg.reasoning.effort } }
              : {}),
          },
        }
      : {}),
  };
}

function getOutputMimeType(
  format: ImageGenerateParams["outputFormat"],
): string {
  switch (format) {
    case "gif":
      return "image/gif";
    case "svg":
      return "image/svg+xml";
    case "webp":
      return "image/webp";
    case "jpg":
      return "image/jpeg";
    default:
      return "image/png";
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
  if (status === undefined && error instanceof Error) {
    const seen = new Set<Error>([error]);
    const nextCause = (current: Error): unknown =>
      current.cause ??
      (current instanceof AggregateError ? current.errors[0] : undefined);
    let cause = nextCause(error);
    let detail: string | undefined;
    while (cause instanceof Error && !seen.has(cause)) {
      seen.add(cause);
      const code =
        "code" in cause && typeof cause.code === "string" ? cause.code : "";
      const reason = cause.message.trim();
      if (code || reason) detail = [code, reason].filter(Boolean).join(": ");
      cause = nextCause(cause);
    }
    if (detail && detail !== message) message += ` (${detail})`;
  }
  message = message
    .replace(/(?:https?|socks5?|wss?):\/\/[^\s)]+/gi, "[redacted-url]")
    .replace(
      /(["']?(?:api[-_ ]?key|authorization)["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?:(?:bearer|basic)\s+)?[^,\s}]+)/gi,
      "$1[redacted]",
    );
  if (apiKey) message = message.split(apiKey).join("[redacted]");
  return `OpenAI image API error${status ? ` (HTTP ${status})` : ""}: ${message}`;
}

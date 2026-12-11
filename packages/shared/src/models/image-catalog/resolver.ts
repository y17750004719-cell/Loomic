import {
  type ImageResolution,
  calculateImageSize,
  resolveImageOptions,
} from "../../image-generation.js";
import {
  type ModelView,
  resolveGeminiOptions,
  resolveOpenAIOptions,
} from "./options.js";
import { resolveImageModelView } from "./registry.js";
import {
  calculateTableSize,
  constrainGridSize,
  fitTargetAreaSize,
  matchImageAspectRatio,
  parseExplicitImageSize,
  parseTargetAreaSize,
} from "./size.js";
import type {
  ImageCatalogInput,
  ImageCatalogProtocol,
  ImageCatalogResolveOptions,
} from "./types.js";

export function resolveImageModelOptions(
  input: ImageCatalogInput,
  protocol: "openai",
  context?: ImageCatalogResolveOptions,
): ReturnType<typeof resolveOpenAIOptions>;
export function resolveImageModelOptions(
  input: ImageCatalogInput,
  protocol: "gemini",
  context?: ImageCatalogResolveOptions,
): ReturnType<typeof resolveGeminiOptions>;
export function resolveImageModelOptions(
  input: ImageCatalogInput,
  protocol: ImageCatalogProtocol,
  context?: ImageCatalogResolveOptions,
):
  | ReturnType<typeof resolveOpenAIOptions>
  | ReturnType<typeof resolveGeminiOptions>;
export function resolveImageModelOptions(
  input: ImageCatalogInput,
  protocol: ImageCatalogProtocol,
  context?: ImageCatalogResolveOptions,
) {
  const view = resolveImageModelView(input.model ?? "", protocol, context);
  return protocol === "gemini"
    ? resolveGeminiOptions(input, view)
    : resolveOpenAIOptions(input, view);
}

const AUTO_SIZE = { width: 1024, height: 1024, size: "auto" };

export function calculateImageModelSize(
  input: ImageCatalogInput,
  protocol: "openai",
  context?: ImageCatalogResolveOptions,
): { width: number; height: number; size: string };
export function calculateImageModelSize(
  input: ImageCatalogInput,
  protocol: ImageCatalogProtocol,
  context?: ImageCatalogResolveOptions,
): { width: number; height: number; size?: string };
export function calculateImageModelSize(
  input: ImageCatalogInput,
  protocol: ImageCatalogProtocol,
  context?: ImageCatalogResolveOptions,
) {
  const view = resolveImageModelView(input.model ?? "", protocol, context);
  return protocol === "gemini"
    ? calculateGeminiModelSize(input, view)
    : calculateOpenAIModelSize(input, view);
}

export function calculateGeminiModelSize(
  input: ImageCatalogInput,
  view: ModelView,
) {
  const strategy = view.sizeStrategy;
  const { aspectRatio, resolution } = resolveGeminiOptions(input, view);
  if (
    strategy.kind === "exact-tier-table" ||
    strategy.kind === "scaled-ratio-table"
  )
    return calculateTableSize(strategy, aspectRatio, resolution);
  const { ratio, customRatio } = resolveImageOptions({
    aspectRatio,
    resolution,
  });
  return calculateImageSize(ratio, resolution as ImageResolution, customRatio);
}

export function calculateOpenAIModelSize(
  input: ImageCatalogInput,
  view: ModelView,
  legacy = false,
) {
  const { sizeStrategy: strategy, capabilities: caps, openaiWire: wire } = view;
  const targetArea =
    strategy.kind === "custom-bounds" && strategy.fitMode === "target-area";
  // The legacy target-area estimator reads only sizing inputs.
  const optionsInput =
    legacy && targetArea
      ? {
          aspectRatio: input.aspectRatio,
          size: input.size,
          resolution: input.resolution,
        }
      : input;
  const options = resolveOpenAIOptions(optionsInput, view, legacy);
  const { resolution } = options;
  const explicitSize =
    input.size && input.size !== "auto" ? input.size : undefined;
  if (targetArea) {
    if (input.aspectRatioMode === "provider") {
      if (resolution === "auto") return { ...AUTO_SIZE };
      const edge = strategy.providerModeEdges[resolution];
      if (!edge)
        throw new Error(
          strategy.resolutionErrorMessage ??
            `Unsupported image resolution: ${resolution}.`,
        );
      return { width: edge, height: edge, size: resolution.toUpperCase() };
    }
    if (
      input.size === "auto" ||
      (!input.size && resolution === "auto" && !input.aspectRatio)
    )
      return { ...AUTO_SIZE };
    const { width, height } = explicitSize
      ? parseTargetAreaSize(explicitSize, strategy)
      : fitTargetAreaSize(
          options.aspectRatio,
          resolution === "auto" ? (caps.defaultResolution ?? "2k") : resolution,
          strategy,
        );
    return { width, height, size: `${width}x${height}` };
  }

  const framedByRatio = wire.framing === "aspect-ratio";
  const tableSize =
    strategy.kind === "exact-tier-table" ||
    strategy.kind === "scaled-ratio-table";
  if (
    !tableSize &&
    (input.size === "auto" || (!explicitSize && resolution === "auto"))
  )
    return { ...AUTO_SIZE };
  let dimensions = tableSize
    ? calculateTableSize(
        strategy,
        caps.aspectRatios?.length
          ? matchImageAspectRatio(
              options.aspectRatio,
              caps.aspectRatios,
              "模型",
            )
          : options.aspectRatio,
        resolution,
      )
    : explicitSize
      ? parseExplicitImageSize(
          explicitSize,
          strategy.kind === "custom-bounds"
            ? strategy.explicitSizeErrorMessage
            : undefined,
        )
      : calculateImageSize(
          options.ratio,
          resolution as ImageResolution,
          options.customRatio,
        );
  if (framedByRatio)
    return {
      ...dimensions,
      size: resolution === "auto" ? "auto" : resolution.toUpperCase(),
    };
  if (strategy.kind === "custom-bounds" && input.outputFormat !== "gif")
    dimensions = constrainGridSize(
      dimensions,
      strategy,
      explicitSize !== undefined,
      options.aspectRatio,
    );
  const size = `${dimensions.width}x${dimensions.height}`;
  if (
    strategy.kind === "fixed-exact-sizes" &&
    !strategy.exactSizes.includes(size)
  )
    throw new Error(`此模型仅支持 ${strategy.exactSizes.join("、")} 或 auto。`);
  return { ...dimensions, size };
}

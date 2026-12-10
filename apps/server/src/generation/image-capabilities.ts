import {
  UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO,
  getImageOutputFormats,
  imageModelSupportsAspectRatio,
  isLayerDecompositionOnlyModel,
  normalizeCanonicalAspectRatio,
  supportsImageOutputCompression,
  supportsTransparentImageFormat,
} from "@loomic/shared";
import type { ImageModelCapabilities, ImageSvgOptions } from "@loomic/shared";
import type { ImageGenerateParams } from "./types.js";
import { GenerationError } from "./utils.js";

export function unsupportedImageOption(message: string): never {
  throw new GenerationError("image", "unsupported_option", message);
}

export function assertCapabilities(
  caps: ImageModelCapabilities | undefined,
  input: Omit<
    ImageGenerateParams,
    "prompt" | "model" | "inputImages" | "svg"
  > & { inputImages?: string[] | undefined; svg?: unknown },
) {
  if (isLayerDecompositionOnlyModel(caps))
    unsupportedImageOption("该模型仅支持拆图层。");
  if (input.editMask && caps?.supportsEditMask !== true)
    unsupportedImageOption("This model does not support edit masks.");
  if (input.task === "upscale" && caps?.nativeUpscale !== true)
    unsupportedImageOption("This model does not support native upscale.");
  if (
    input.aspectRatioMode &&
    (!caps?.providerAspectRatio || !imageModelSupportsAspectRatio(caps))
  )
    unsupportedImageOption(UNSUPPORTED_PROVIDER_IMAGE_ASPECT_RATIO);
  if (!caps) return;
  const mode = input.inputImages?.length ? "image-to-image" : "text-to-image";
  if (
    input.aspectRatio !== undefined &&
    input.size === undefined &&
    !caps.supportsCustomSize &&
    caps.aspectRatios &&
    !caps.aspectRatios.includes(
      normalizeCanonicalAspectRatio(input.aspectRatio),
    )
  )
    unsupportedImageOption(
      `This model does not support aspectRatio "${input.aspectRatio}". Supported: ${caps.aspectRatios.join(", ")}.`,
    );
  if (
    input.resolution !== undefined &&
    (!caps.resolutions.length || !caps.resolutions.includes(input.resolution))
  )
    unsupportedImageOption(
      `This model does not support resolution "${input.resolution}". Supported: ${caps.resolutions.join(", ") || "none"}.`,
    );
  if (
    input.quality !== undefined &&
    (!caps.qualities.length || !caps.qualities.includes(input.quality))
  )
    unsupportedImageOption(
      `This model does not support quality "${input.quality}". Supported: ${caps.qualities.join(", ") || "none"}.`,
    );
  if (
    input.thinkingLevel !== undefined &&
    !caps.thinkingLevels?.includes(input.thinkingLevel)
  )
    unsupportedImageOption(
      `This model does not support thinkingLevel "${input.thinkingLevel}".`,
    );
  if (
    input.inputFidelity !== undefined &&
    (!input.inputImages?.length ||
      !caps.inputFidelities?.includes(input.inputFidelity))
  )
    unsupportedImageOption(
      `This model does not support inputFidelity "${input.inputFidelity}".`,
    );
  if (
    input.outputFormat !== undefined &&
    !getImageOutputFormats(caps, mode).includes(input.outputFormat)
  )
    unsupportedImageOption(
      `This model does not support outputFormat "${input.outputFormat}".`,
    );
  if (
    input.complexity !== undefined &&
    (!caps.complexityLevels?.includes(input.complexity) ||
      (input.outputFormat === "gif" && caps.gif?.excludeComplexity))
  )
    unsupportedImageOption(
      `This model does not support complexity "${input.complexity}".`,
    );
  if (
    input.size !== undefined &&
    caps.exactSizes &&
    !caps.exactSizes.includes(input.size)
  )
    unsupportedImageOption(
      `This model does not support exact image size "${input.size}". Supported: ${caps.exactSizes.join(", ")}.`,
    );
  if (
    input.size !== undefined &&
    caps.supportsExactSize !== true &&
    caps.supportsCustomSize !== true
  )
    unsupportedImageOption(
      `This model does not support exact image size "${input.size}".`,
    );
  if (input.n !== undefined && input.n > caps.maxOutputs)
    unsupportedImageOption(
      `This model supports at most ${caps.maxOutputs} output image(s).`,
    );
  if (
    input.inputImages &&
    input.inputImages.length > (caps.maxInputImages ?? 0)
  )
    unsupportedImageOption(
      `This model accepts at most ${caps.maxInputImages ?? 0} reference image(s).`,
    );
  if (input.inputImages?.length && !caps.inputModes.includes("image-to-image"))
    unsupportedImageOption("This model does not support reference images.");
  if (
    input.background !== undefined &&
    (!caps.backgrounds?.includes(input.background) ||
      input.outputFormat === "gif" ||
      (input.background === "transparent" &&
        !supportsTransparentImageFormat(input.outputFormat)))
  )
    unsupportedImageOption(
      `This model does not support background "${input.background}".`,
    );
  if (
    input.outputCompression !== undefined &&
    (!caps.supportsOutputCompression ||
      !supportsImageOutputCompression(input.outputFormat))
  )
    unsupportedImageOption("This model does not support outputCompression.");
  if (
    input.moderation !== undefined &&
    !caps.moderationLevels?.includes(input.moderation)
  )
    unsupportedImageOption(
      `This model does not support moderation "${input.moderation}".`,
    );
  const gif = caps.gif;
  if (
    input.outputFormat === "gif" &&
    gif?.requiresAutoSize &&
    (input.size !== undefined ||
      (input.resolution !== undefined && input.resolution !== "auto"))
  )
    unsupportedImageOption(
      "This model requires automatic size for GIF output.",
    );
  if (input.frameCount !== undefined) {
    if (input.outputFormat !== "gif" || !gif?.modes.includes(mode))
      unsupportedImageOption(
        "This model does not support animated GIF output.",
      );
    if (
      input.frameCount < gif.frameCountRange[0] ||
      input.frameCount > gif.frameCountRange[1]
    )
      unsupportedImageOption(
        `frameCount must be between ${gif.frameCountRange[0]} and ${gif.frameCountRange[1]}.`,
      );
  }
  if (input.frameDurationMs !== undefined) {
    if (input.outputFormat !== "gif" || !gif?.modes.includes(mode))
      unsupportedImageOption("This model does not support GIF frame duration.");
    if (
      input.frameDurationMs < gif.minFrameDurationMs ||
      (gif.frameDurationStepMs &&
        input.frameDurationMs % gif.frameDurationStepMs !== 0)
    )
      unsupportedImageOption(
        "frameDurationMs is outside this model's supported range.",
      );
  }
  if (input.svg !== undefined || input.outputFormat === "svg") {
    const svg = input.svg as ImageSvgOptions | undefined;
    if (input.outputFormat !== "svg" || !caps.svg?.modes.includes(mode))
      unsupportedImageOption("This model does not support SVG output.");
    if (caps.svg.modelRequired && svg?.model !== caps.svg.model)
      unsupportedImageOption(`SVG output requires model ${caps.svg.model}.`);
    if (
      svg?.model &&
      !caps.svg.allowCustomModel &&
      svg.model !== caps.svg.model
    )
      unsupportedImageOption(
        "This model does not support a custom SVG author model.",
      );
    if (
      svg?.reasoning?.effort &&
      !caps.svg.reasoningEfforts.includes(svg.reasoning.effort)
    )
      unsupportedImageOption(
        "This model does not support the requested SVG reasoning effort.",
      );
  }
}

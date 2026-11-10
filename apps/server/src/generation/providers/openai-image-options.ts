import {
  type ImageOutputOptions,
  type OpenAIImageOptions,
  calculateOpenAIImageSize,
} from "@loomic/shared";
import { z } from "zod";
import type { ImageGenerateParams } from "../types.js";
import { GenerationError } from "../utils.js";

export function validateOpenAIGifSize(
  params: ImageGenerateParams,
  provider: string,
): void {
  if (params.outputFormat !== "gif") return;
  const { width, height, size } = calculateOpenAIImageSize(params);
  if (size === "auto") return;
  const frameCount =
    (params.providerOptions?.openai as OpenAIImageOptions | undefined)
      ?.frameCount ?? 9;
  // Check necessary bounds; the API owns the supported sheet layouts.
  const capacity = Math.floor(3840 / width) * Math.floor(3840 / height);
  if (width * height * frameCount > 8_294_400 || capacity < frameCount) {
    throw new GenerationError(
      provider,
      "invalid_gif_size",
      `GIF 每帧 ${width}×${height}、${frameCount} 帧超出尺寸组合限制（拼帧长边不超过 3840px，总像素不超过 8,294,400）。尚未向供应商发起生成。可保留帧数和质量，将 resolution 改为 auto，或减少帧数/缩小每帧尺寸。调整用户指定的参数前请先说明；如果尺寸是硬性要求，先让用户选择。`,
    );
  }
}

export const openAIImageOptionsSchema = z
  .object({
    frameCount: z.number().int().min(2).max(16).optional(),
    frameDurationMs: z
      .number()
      .int()
      .min(20)
      .max(2000)
      .multipleOf(10)
      .optional(),
    background: z.enum(["auto", "opaque", "transparent"]).optional(),
    outputCompression: z.number().int().min(0).max(100).optional(),
    complexity: z.enum(["low", "medium", "high"]).optional(),
    size: z
      .string()
      .regex(/^(?:auto|[1-9]\d{1,4}x[1-9]\d{1,4})$/)
      .optional(),
    moderation: z.enum(["auto", "low"]).optional(),
    inputFidelity: z.enum(["high", "low"]).optional(),
  })
  .strict();

export function validateOpenAIImageOutputOptions(
  options: ImageOutputOptions,
  context: z.RefinementCtx,
) {
  const input = options.providerOptions?.openai as
    | z.infer<typeof openAIImageOptionsSchema>
    | undefined;
  if (!input) return;
  const addIssue = (field: string, message: string) =>
    context.addIssue({
      code: "custom",
      path: ["providerOptions", "openai", field],
      message,
    });
  if (
    options.outputFormat !== "gif" &&
    (input.frameCount !== undefined || input.frameDurationMs !== undefined)
  ) {
    addIssue("frameCount", "GIF frame options require outputFormat=gif");
  }
  if (
    input.outputCompression !== undefined &&
    options.outputFormat !== "jpg" &&
    options.outputFormat !== "webp"
  ) {
    addIssue(
      "outputCompression",
      "Output compression is only available for JPEG and WebP",
    );
  }
  if (
    input.background === "transparent" &&
    options.outputFormat !== undefined &&
    options.outputFormat !== "png" &&
    options.outputFormat !== "webp"
  ) {
    addIssue(
      "background",
      "Transparent backgrounds require PNG or WebP output",
    );
  }
}

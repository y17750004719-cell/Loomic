import type { ImageOutputOptions } from "@loomic/shared";
import { z } from "zod";
import { openAIImageOptionsSchema } from "./openai-image-options.js";

export const imageProviderOptionsSchema = z
  .object({
    openai: openAIImageOptionsSchema.optional(),
  })
  .strict();

export function validateImageProviderOptions(
  options: ImageOutputOptions,
  context: z.RefinementCtx,
) {
  const issue = (field: string, message: string) =>
    context.addIssue({ code: "custom", path: [field], message });
  if (
    options.outputCompression !== undefined &&
    options.outputFormat !== "jpg" &&
    options.outputFormat !== "webp"
  )
    issue("outputCompression", "Output compression requires JPEG or WebP.");
  if (
    options.background === "transparent" &&
    options.outputFormat !== undefined &&
    options.outputFormat !== "png" &&
    options.outputFormat !== "webp"
  )
    issue("background", "Transparent backgrounds require PNG or WebP output.");
  if (
    options.outputFormat !== "gif" &&
    (options.frameCount !== undefined || options.frameDurationMs !== undefined)
  )
    issue("frameCount", "GIF frame options require outputFormat=gif.");
  if (options.svg !== undefined && options.outputFormat !== "svg")
    issue("svg", "SVG options require outputFormat=svg.");
}

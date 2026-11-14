import { z } from "zod";

/**
 * OpenAI Images API request-field baseline.
 * Sources: https://developers.openai.com/api/reference/resources/images/methods/generate
 * and https://developers.openai.com/api/reference/resources/images/methods/edit
 */
export type OpenAIImageModel = string;
export type OpenAIImageOutputFormat = "png" | "webp" | "jpeg" | "gif" | "svg";
export type OpenAIImageQuality =
  | "auto"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max"
  | "standard"
  | "hd";

const effortSchema = z.enum([
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

export const openAIImagesSvgOptionsSchema = z
  .object({
    model: z.string().min(1).optional(),
    reasoning: z
      .object({ effort: effortSchema.optional() })
      .strict()
      .optional(),
  })
  .strict();

const outputFields = {
  n: z.number().int().min(1).max(10).optional(),
  size: z.string().min(1).optional(),
  quality: z
    .enum(["auto", "low", "medium", "high", "xhigh", "max", "standard", "hd"])
    .optional(),
  background: z.enum(["transparent", "opaque", "auto"]).optional(),
  complexity: z.enum(["low", "medium", "high"]).optional(),
  moderation: z.enum(["low", "auto"]).optional(),
  output_format: z.enum(["png", "webp", "jpeg", "gif", "svg"]).optional(),
  output_compression: z.number().int().min(0).max(100).optional(),
  stream: z.boolean().optional(),
  partial_images: z.number().int().min(0).max(3).optional(),
  frame_count: z.number().int().min(2).max(16).optional(),
  frame_duration_ms: z.number().int().min(20).optional(),
  svg: openAIImagesSvgOptionsSchema.optional(),
  safety_identifier: z.string().max(128).optional(),
  user: z.string().optional(),
};

function addOutputCombinationIssues(
  input: z.infer<z.ZodObject<typeof outputFields>>,
  context: z.RefinementCtx,
  endpoint: "generations" | "edits",
) {
  const format = input.output_format;
  const n = input.n ?? 1;
  const issue = (field: string, message: string) =>
    context.addIssue({ code: "custom", path: [field], message });

  if (
    format !== "gif" &&
    (input.frame_count !== undefined || input.frame_duration_ms !== undefined)
  )
    issue("frame_count", "GIF frame options require output_format=gif.");
  if (input.svg !== undefined && format !== "svg")
    issue("svg", "SVG options require output_format=svg.");

  if (
    input.output_compression !== undefined &&
    format !== "webp" &&
    format !== "jpeg"
  )
    issue(
      "output_compression",
      "output_compression requires webp or jpeg output.",
    );
  if (
    format !== undefined &&
    input.background === "transparent" &&
    format !== "png" &&
    format !== "webp"
  )
    issue("background", "Transparent backgrounds require png or webp output.");
  if ((format === "gif" || format === "svg") && n !== 1)
    issue("n", `${format} output requires n=1.`);
  if (
    (format === "gif" || format === "svg") &&
    (input.stream === true || (input.partial_images ?? 0) > 0)
  )
    issue(
      "stream",
      `${format} output does not support streaming or partial images.`,
    );
  if ((input.partial_images ?? 0) > 0 && input.stream !== true)
    issue("partial_images", "partial_images requires stream=true.");
  if (endpoint === "edits" && format === "gif" && "mask" in input && input.mask)
    issue("mask", "GIF edits do not support masks.");
}

export const openAIImagesGenerationsRequestSchema = z
  .object({
    model: z.string().min(1),
    prompt: z.string().min(1).max(32_000),
    ...outputFields,
    response_format: z.enum(["url", "b64_json"]).optional(),
    style: z.enum(["vivid", "natural"]).optional(),
  })
  .strict()
  .superRefine((input, context) => {
    addOutputCombinationIssues(input, context, "generations");
    const isGptImageModel =
      input.model.startsWith("gpt-image-") ||
      input.model.startsWith("chatgpt-image-latest");
    if (!isGptImageModel) return;
    if (input.response_format !== undefined)
      context.addIssue({
        code: "custom",
        path: ["response_format"],
        message: "response_format is not supported for GPT Image models.",
      });
    if (input.style !== undefined)
      context.addIssue({
        code: "custom",
        path: ["style"],
        message: "style is not supported for GPT Image models.",
      });
    if (input.quality === "standard" || input.quality === "hd")
      context.addIssue({
        code: "custom",
        path: ["quality"],
        message:
          "standard and hd quality are only supported for legacy models.",
      });
  });

const imageReferenceSchema = z
  .object({
    file_id: z.string().min(1).optional(),
    image_url: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((input, context) => {
    if (
      Number(input.file_id !== undefined) +
        Number(input.image_url !== undefined) !==
      1
    )
      context.addIssue({
        code: "custom",
        message: "Provide exactly one of file_id or image_url.",
      });
  });

export const openAIImagesEditsRequestSchema = z
  .object({
    model: z.string().min(1).optional(),
    prompt: z.string().min(1).max(32_000),
    images: z.array(imageReferenceSchema).min(1).max(16),
    mask: imageReferenceSchema.optional(),
    markup: imageReferenceSchema.optional(),
    input_fidelity: z.enum(["high", "low"]).optional(),
    ...outputFields,
  })
  .strict()
  .superRefine((input, context) => {
    addOutputCombinationIssues(input, context, "edits");
    if (input.mask && input.markup)
      context.addIssue({
        code: "custom",
        path: ["markup"],
        message: "mask and markup are mutually exclusive.",
      });
    if (input.output_format === "gif" && input.markup)
      context.addIssue({
        code: "custom",
        path: ["markup"],
        message: "GIF edits do not support markup.",
      });
  });

export type OpenAIImagesSvgOptions = z.infer<
  typeof openAIImagesSvgOptionsSchema
>;
export type OpenAIImagesGenerationsRequest = z.infer<
  typeof openAIImagesGenerationsRequestSchema
>;
export type OpenAIImagesEditsRequest = z.infer<
  typeof openAIImagesEditsRequestSchema
>;

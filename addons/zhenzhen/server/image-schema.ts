import { z } from "zod";
import {
  ZHENZHEN_IMAGE_OUTPUT_FORMATS,
  calculateZhenzhenImageSize,
  getZhenzhenImageCapabilities,
  resolveZhenzhenImageOptions,
} from "../image-options.js";
import type {
  ImageGenerateParams,
  ImageOutputOptions,
} from "../image-types.js";
import { normalizeLegacyImageOutputOptions } from "../legacy-image-options.js";

import { ZhenzhenVideoError as GenerationError } from "./errors.js";

export function getZhenzhenImageDimensions(params: ImageGenerateParams) {
  return calculateZhenzhenImageSize(params);
}

export const zhenzhenImageOptionsSchema = z
  .object({
    size: z
      .string()
      .regex(/^(?:auto|\d+x\d+|\d+(?:\.\d+)?(?::\d+(?:\.\d+)?)?)$/)
      .optional()
      .describe(
        "ZHENZHEN native size: auto, ratio (16:9), or exact pixels (1024x1024). Exact pixels override ratio and resolution.",
      ),
  })
  .strict();

export function validateZhenzhenImageOutputOptions(
  options: ImageOutputOptions,
  context: z.RefinementCtx,
) {
  const input = options.providerOptions?.zhenzhen as
    | z.infer<typeof zhenzhenImageOptionsSchema>
    | undefined;
  const issue = (field: string, message: string) =>
    context.addIssue({
      code: "custom",
      path: ["providerOptions", "zhenzhen", field],
      message,
    });
  if (
    options.outputFormat === "gif" &&
    options.frameDurationMs !== undefined &&
    options.frameDurationMs % 10 !== 0
  )
    context.addIssue({
      code: "custom",
      path: ["frameDurationMs"],
      message: "ZHENZHEN GIF frame duration must use 10ms increments.",
    });
  if (options.outputFormat === "gif" && options.complexity !== undefined)
    context.addIssue({
      code: "custom",
      path: ["complexity"],
      message: "ZHENZHEN complexity is available for static images only.",
    });
  if (!input) return;
  if (
    options.outputFormat === "gif" &&
    input.size &&
    input.size !== "auto" &&
    !/^\d+x\d+$/.test(input.size)
  )
    issue(
      "size",
      "ZHENZHEN GIF size must be auto or exact pixels, such as 512x512.",
    );
}

export function validateZhenzhenGifSize(
  params: ImageGenerateParams,
  provider: string,
) {
  if (
    params.outputFormat !== "gif" ||
    (params.providerOptions?.zhenzhen as { size?: string } | undefined)
      ?.size === "auto" ||
    (resolveZhenzhenImageOptions(params).resolution === "auto" &&
      !(params.providerOptions?.zhenzhen as { size?: string } | undefined)
        ?.size)
  )
    return;
  const { width, height } = getZhenzhenImageDimensions(params);
  const input = zhenzhenImageOptionsSchema.parse(
    params.providerOptions?.zhenzhen ?? {},
  );
  const frames = params.frameCount ?? 9;
  const [columns, rows]: [number, number] =
    frames <= 8
      ? [4, 2]
      : frames === 9
        ? [3, 3]
        : frames <= 12
          ? [4, 3]
          : [4, 4];
  const layouts: [number, number][] = [
    [columns, rows],
    [rows, columns],
  ];
  const fits = layouts.some(([x, y]) => {
    const w = width * x;
    const h = height * y;
    return (
      Math.max(w, h) <= 3840 &&
      w * h <= 8_294_400 &&
      Math.max(w / h, h / w) <= 3
    );
  });
  if (!fits)
    throw new GenerationError(
      provider,
      "invalid_gif_size",
      `ZHENZHEN GIF 每帧 ${width}×${height}、${frames} 帧超出固定拼帧布局限制（长边 ≤3840px、面积 ≤8294400px、长宽比 ≤3:1）。请先向用户说明，再调整为 resolution=auto、减少帧数或缩小尺寸。`,
    );
}

export const zhenzhenImageRequestSchema = z.preprocess(
  normalizeLegacyImageOutputOptions,
  z
    .object({
      model: z.string(),
      apiVersion: z.literal("v2").optional(),
      ratio: z.string().optional(),
      customRatio: z.string().optional(),
      resolution: z.string().optional(),
      quality: z.string().optional(),
      outputFormat: z.enum(ZHENZHEN_IMAGE_OUTPUT_FORMATS).optional(),
      n: z.number().int().min(1).max(10).optional(),
      background: z.enum(["auto", "opaque", "transparent"]).optional(),
      outputCompression: z.number().int().min(0).max(100).optional(),
      complexity: z.enum(["low", "medium", "high"]).optional(),
      moderation: z.enum(["auto", "low"]).optional(),
      frameCount: z.number().int().min(2).max(16).optional(),
      frameDurationMs: z.number().int().min(20).optional(),
      svg: z
        .object({
          model: z.string().min(1).optional(),
          reasoning: z
            .object({
              effort: z
                .enum([
                  "none",
                  "minimal",
                  "low",
                  "medium",
                  "high",
                  "xhigh",
                  "max",
                ])
                .optional(),
            })
            .strict()
            .optional(),
        })
        .strict()
        .optional(),
      providerOptions: z
        .object({ zhenzhen: zhenzhenImageOptionsSchema.optional() })
        .strict()
        .optional(),
      inputImages: z.array(z.string()).optional(),
    })
    .superRefine((input, context) => {
      validateImageProviderOptions(input, context);
      validateZhenzhenImageOutputOptions(input, context);
      try {
        const options = resolveZhenzhenImageOptions(input);
        const capabilities = getZhenzhenImageCapabilities(input.model);
        const outputCount = input.n ?? 1;
        if (outputCount > capabilities.imageCapabilities.maxOutputs)
          context.addIssue({
            code: "custom",
            path: ["n"],
            message: `ZHENZHEN model supports at most ${capabilities.imageCapabilities.maxOutputs} output image(s).`,
          });
        if (
          (input.outputFormat === "svg" || input.outputFormat === "gif") &&
          outputCount !== 1
        )
          context.addIssue({
            code: "custom",
            path: ["n"],
            message: "SVG and GIF output require n=1.",
          });
        if (
          input.outputFormat &&
          !capabilities.imageCapabilities.outputFormats.includes(
            input.outputFormat,
          )
        )
          throw new Error(
            `${input.outputFormat} output is not supported for ${input.model}.`,
          );
        if (input.outputFormat === "svg") {
          if (!capabilities.supportsSvgOutput || input.inputImages?.length)
            throw new Error(
              "ZHENZHEN SVG output requires a GPT Image 2.6 model and text input.",
            );
          if (input.svg?.model !== "gpt-5.4-mini")
            throw new Error(
              'ZHENZHEN SVG output requires svg.model="gpt-5.4-mini".',
            );
        }
        const nativeSize = input.providerOptions?.zhenzhen?.size;
        if (
          !nativeSize?.includes("x") &&
          nativeSize !== "auto" &&
          !capabilities.resolutions.includes(options.resolution)
        )
          throw new Error(
            `ZHENZHEN model supports resolutions: ${capabilities.resolutions.join(", ")}.`,
          );
        const { width, height } = calculateZhenzhenImageSize(input);
        if (Math.min(width, height) < 16)
          throw new Error("ZHENZHEN preview size is too small for this ratio.");
        if ((input.inputImages?.length ?? 0) > capabilities.maxInputImages)
          context.addIssue({
            code: "custom",
            path: ["inputImages"],
            message: `ZHENZHEN model accepts at most ${capabilities.maxInputImages} reference images.`,
          });
      } catch (error) {
        context.addIssue({
          code: "custom",
          message:
            error instanceof Error
              ? error.message
              : "Invalid ZHENZHEN image options",
        });
      }
    })
    .transform(({ model, inputImages, ...input }) => {
      const { ratio, resolution, quality } = resolveZhenzhenImageOptions({
        ...input,
        model,
      });
      return { ...input, ratio, resolution, quality };
    }),
);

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

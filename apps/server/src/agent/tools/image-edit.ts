import type { ImageGenerationOptions } from "@loomic/shared";
import { tool } from "langchain";
import { z } from "zod";

import type { LocalClient } from "../../database/user.js";
import { generateImage } from "../../generation/image-generation.js";
import {
  type ImageOutputOptions,
  imageGenerationFields,
  imageOptionsSchema,
  imageOutputFields,
  imageOutputOptionsSchema,
  validateImageOptions,
  validateImageOutputOptions,
} from "../../generation/image-options.js";
import {
  type AvailableModel,
  getAvailableImageModels,
  resolveImageProviderName,
} from "../../generation/providers/registry.js";
import { GenerationError } from "../../generation/utils.js";
import { structuredLogger } from "../../utils/structured-logger.js";
import { getAgentConfigurable } from "../agent-config.js";
import { fetchSourceAsset } from "./asset-service.js";
import type { PersistImageFn, SubmitImageJobFn } from "./image-generate.js";

const DEFAULT_MODEL = "change2pro/image-openai:gpt-image-2";

/**
 * Build the zod schema dynamically from the models available in the registry.
 * Only includes models that support image editing (inputImages capability).
 */
function buildImageEditSchema(models: AvailableModel[]) {
  // Filter to models that support editing (have inputImages capability)
  const editModels = models.filter((m) => {
    const desc = m.description.toLowerCase();
    return desc.includes("editing") || desc.includes("edit");
  });

  const modelIds =
    editModels.length > 0
      ? editModels.map((m) => m.id)
      : models.map((m) => m.id); // Fallback to all models if no explicit edit models

  const defaultModel = modelIds.includes(DEFAULT_MODEL)
    ? DEFAULT_MODEL
    : (modelIds[0] ?? DEFAULT_MODEL);

  const modelDescription = editModels.length
    ? `Model to use for editing. Available:\n${editModels.map((m) => `- ${m.id}: ${m.displayName} — ${m.description}`).join("\n")}`
    : "Model identifier for image editing";

  const modelField =
    modelIds.length >= 1
      ? z
          .enum(modelIds as [string, ...string[]])
          .default(defaultModel as (typeof modelIds)[number])
          .describe(modelDescription)
      : z.string().default(DEFAULT_MODEL).describe(modelDescription);

  return z
    .object({
      sourceAssetId: z
        .string()
        .min(1)
        .describe(
          "Asset ID of the source image to edit. Get this from inspect_canvas or from the canvas context.",
        ),
      instruction: z
        .string()
        .min(1)
        .describe(
          "Detailed editing instruction describing what changes to make to the image. Be specific about what should change.",
        ),
      title: z
        .string()
        .optional()
        .describe(
          "Optional title for the edited image. If not provided, will use the source image title with ' (edited)' suffix.",
        ),
      model: modelField,
      ...imageGenerationFields,
      ratio: imageGenerationFields.ratio.describe(
        "Aspect ratio preset; omit to preserve the source image ratio.",
      ),
      ...imageOutputFields,
      outputFormat: imageOutputFields.outputFormat.describe(
        "Output image format. Defaults to source image format.",
      ),
      placementX: z
        .number()
        .optional()
        .describe(
          "Optional left edge x coordinate on canvas. If not provided, will place near the source image.",
        ),
      placementY: z
        .number()
        .optional()
        .describe(
          "Optional top edge y coordinate on canvas. If not provided, will place near the source image.",
        ),
      placementWidth: z
        .number()
        .optional()
        .describe("Display width on canvas. Defaults to source image width."),
      placementHeight: z
        .number()
        .optional()
        .describe("Display height on canvas. Defaults to source image height."),
    })
    .strict()
    .superRefine((input, context) => {
      validateImageOptions(input, context);
      validateImageOutputOptions(input, context);
      if (
        input.outputFormat === "gif" &&
        !editModels.some(
          (model) =>
            model.id === input.model && model.supportsGifAnimation === true,
        ) &&
        !(
          editModels.length === 0 &&
          models.some(
            (model) =>
              model.id === input.model && model.supportsGifAnimation === true,
          )
        )
      ) {
        context.addIssue({
          code: "custom",
          path: ["outputFormat"],
          message:
            "Animated GIF output requires a model with GIF animation support.",
        });
      }
    });
}

type ImageEditInput = ImageGenerationOptions &
  ImageOutputOptions & {
    sourceAssetId: string;
    instruction: string;
    title?: string;
    model: string;
    placementX?: number;
    placementY?: number;
    placementWidth?: number;
    placementHeight?: number;
  };

type ImageEditResult = {
  summary: string;
  title?: string;
  assetId?: string;
  parentAssetId?: string;
  version?: number;
  imageUrl?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  error?: string;
  errorCode?: string;
  jobId?: string;
  canvasElementId?: string;
  jobType?: "image_generation";
  jobPending?: boolean;
  placement?: { x: number; y: number; width: number; height: number };
};

/**
 * Function to fetch source asset metadata and image URL.
 * This would query the assets table and return the parent info.
 */
export type FetchSourceAssetFn = (sourceAssetId: string) => Promise<{
  url: string;
  title?: string;
  width?: number;
  height?: number;
  mimeType?: string;
  version: number;
  parentAssetId?: string;
}>;

export async function runImageEdit(
  initialInput: ImageEditInput,
  persistImage?: PersistImageFn,
  submitImageJob?: SubmitImageJobFn,
  userClient?: LocalClient,
  attachmentMap?: Record<string, string>,
): Promise<ImageEditResult> {
  const t0 = Date.now();
  const lap = (label: string, extra?: Record<string, unknown>) => {
    structuredLogger.info("image_edit_step", {
      label,
      elapsed_ms: Date.now() - t0,
      ...extra,
    });
  };

  // Fetch source asset metadata
  if (!userClient) {
    return {
      summary: "Image editing is not available: user client not configured.",
      error: "userClient not provided",
    };
  }

  let sourceAsset: Awaited<ReturnType<FetchSourceAssetFn>>;
  try {
    lap("fetch_source_asset", { sourceAssetId: initialInput.sourceAssetId });
    sourceAsset = await fetchSourceAsset(
      userClient,
      initialInput.sourceAssetId,
    );
    lap("source_asset_fetched", {
      width: sourceAsset.width,
      height: sourceAsset.height,
      version: sourceAsset.version,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return {
      summary: `Failed to fetch source image: ${message}. Make sure the assetId is correct.`,
      error: message,
    };
  }

  // Resolve sourceAssetId to image URL (either from attachmentMap or source asset URL)
  let sourceImageUrl = sourceAsset.url;
  if (attachmentMap?.[initialInput.sourceAssetId]) {
    sourceImageUrl =
      attachmentMap[initialInput.sourceAssetId] ?? sourceAsset.url;
  }

  // Validate source image URL
  if (
    !sourceImageUrl.startsWith("http://") &&
    !sourceImageUrl.startsWith("https://") &&
    !sourceImageUrl.startsWith("data:")
  ) {
    return {
      summary: `Invalid source image URL: ${sourceImageUrl}. Cannot proceed with editing.`,
      error: "Invalid source image URL format",
    };
  }

  // Build the edit prompt combining instruction with metadata
  const editPrompt = initialInput.instruction;

  // Determine title for edited image
  const editedTitle =
    initialInput.title ||
    (sourceAsset.title ? `${sourceAsset.title} (edited)` : "Edited image");

  // Edits preserve the source ratio unless the caller selects another ratio.
  const imageOptions: ImageGenerationOptions = initialInput.ratio
    ? imageOptionsSchema.parse(initialInput)
    : {
        ...imageOptionsSchema.parse(initialInput),
        ratio: "custom",
        customRatio:
          sourceAsset.width && sourceAsset.height
            ? `${sourceAsset.width}:${sourceAsset.height}`
            : "1:1",
      };

  // Job mode: submit to the local queue
  if (submitImageJob) {
    try {
      lap("job_submit", { model: initialInput.model });
      const jobResult = await submitImageJob({
        prompt: editPrompt,
        title: editedTitle,
        model: initialInput.model,
        ...imageOptions,
        inputImages: [sourceImageUrl],
        ...imageOutputOptionsSchema.parse(initialInput),
        ...(initialInput.placementX !== undefined
          ? { placementX: initialInput.placementX }
          : {}),
        ...(initialInput.placementY !== undefined
          ? { placementY: initialInput.placementY }
          : {}),
        ...(initialInput.placementWidth || sourceAsset.width
          ? { placementWidth: initialInput.placementWidth || sourceAsset.width }
          : {}),
        ...(initialInput.placementHeight || sourceAsset.height
          ? {
              placementHeight:
                initialInput.placementHeight || sourceAsset.height,
            }
          : {}),
      });

      if (jobResult.pending) {
        return {
          summary:
            "Image editing continues in the background. It will appear on the canvas when ready. Do not resubmit this request; the user can keep chatting.",
          jobId: jobResult.jobId,
          jobType: "image_generation",
          jobPending: true,
        };
      }

      if (jobResult.error) {
        lap("job_failed", { error: jobResult.error });
        return {
          summary: `Image editing failed with model ${initialInput.model}: ${jobResult.error}. Do not automatically retry; let the user decide whether to try again.`,
          error: jobResult.error,
          jobId: jobResult.jobId,
          jobType: "image_generation" as const,
        };
      }
      lap("job_complete", { jobId: jobResult.jobId });

      const result: ImageEditResult = {
        summary: `Edited image (${jobResult.width ?? 0}x${jobResult.height ?? 0}) via ${initialInput.model}`,
        title: editedTitle,
        parentAssetId: initialInput.sourceAssetId,
        version: sourceAsset.version + 1,
        jobId: jobResult.jobId,
        ...(jobResult.canvasElementId
          ? { canvasElementId: jobResult.canvasElementId }
          : {}),
        ...(jobResult.assetId != null ? { assetId: jobResult.assetId } : {}),
        imageUrl: jobResult.imageUrl ?? "",
        mimeType: jobResult.mimeType ?? sourceAsset.mimeType ?? "image/png",
        ...(jobResult.width != null ? { width: jobResult.width } : {}),
        ...(jobResult.height != null ? { height: jobResult.height } : {}),
      };
      if (initialInput.placementX != null && initialInput.placementY != null) {
        result.placement = {
          x: initialInput.placementX,
          y: initialInput.placementY,
          width: initialInput.placementWidth ?? sourceAsset.width ?? 512,
          height: initialInput.placementHeight ?? sourceAsset.height ?? 512,
        };
      }
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        summary: `Image editing failed with model ${initialInput.model}: ${message}`,
        error: message,
        ...(error instanceof GenerationError ? { errorCode: error.code } : {}),
      };
    }
  }

  // Direct generation mode
  try {
    lap("direct_edit_start", { model: initialInput.model });
    const providerName = resolveImageProviderName(initialInput.model);
    const outputOptions = imageOutputOptionsSchema.parse(initialInput);

    const result = await generateImage(providerName, {
      prompt: editPrompt,
      model: initialInput.model,
      ...imageOptions,
      ...outputOptions,

      inputImages: [sourceImageUrl],
    });
    lap("direct_edit_done", { width: result.width, height: result.height });

    let imageUrl = result.url;
    let assetId: string | undefined;
    if (persistImage) {
      try {
        const persisted = await persistImage(
          result.url,
          result.mimeType,
          editPrompt,
        );
        imageUrl = persisted.url;
        assetId = persisted.assetId;
        lap("persist_image_done");
      } catch {
        // Fall back to ephemeral URL if upload fails
      }
    }

    const directResult: ImageEditResult = {
      summary: `Edited image (${result.width}x${result.height}) via ${initialInput.model}`,
      title: editedTitle,
      parentAssetId: initialInput.sourceAssetId,
      version: sourceAsset.version + 1,
      ...(assetId ? { assetId } : {}),
      imageUrl,
      mimeType: result.mimeType,
      width: result.width,
      height: result.height,
    };
    if (initialInput.placementX != null && initialInput.placementY != null) {
      directResult.placement = {
        x: initialInput.placementX,
        y: initialInput.placementY,
        width: initialInput.placementWidth ?? sourceAsset.width ?? 512,
        height: initialInput.placementHeight ?? sourceAsset.height ?? 512,
      };
    }
    return directResult;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return {
      summary: `Image editing failed: ${message}`,
      error: message,
      ...(error instanceof GenerationError ? { errorCode: error.code } : {}),
    };
  }
}

export function createImageEditTool(deps?: {
  createUserClient: (accessToken: string) => LocalClient;
  persistImage?: PersistImageFn;
  submitImageJob?: SubmitImageJobFn;
  availableModels?: AvailableModel[];
}) {
  const models = deps?.availableModels ?? getAvailableImageModels();

  const editModels = models.filter((m) => {
    const desc = m.description.toLowerCase();
    return desc.includes("editing") || desc.includes("edit");
  });

  const modelSummary =
    editModels.length > 0
      ? editModels.map((m) => `${m.displayName} (${m.id})`).join(", ")
      : "No editing-capable models available";

  return tool(
    async (input: ImageEditInput, config: unknown) => {
      const configurable = getAgentConfigurable(config);
      const attachmentMap = configurable.user_attachment_map;
      const accessToken = configurable.access_token;

      if (!accessToken || !deps?.createUserClient) {
        return {
          summary:
            "Image editing is not available: user authentication not configured.",
          error: "accessToken or createUserClient not available",
        };
      }

      const userClient = deps.createUserClient(accessToken);

      return await runImageEdit(
        input,
        deps?.persistImage,
        deps?.submitImageJob,
        userClient,
        attachmentMap,
      );
    },
    {
      name: "edit_image",
      description: `Edit an existing image using AI. This tool modifies a source image based on your instruction while preserving context and creating a version chain. Use this when the user asks to modify, change, or edit an existing image on the canvas. Available models: ${modelSummary}. Returns the edited image URL and version info.`,
      schema: buildImageEditSchema(models),
    },
  );
}

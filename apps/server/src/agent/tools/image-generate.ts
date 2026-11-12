import type {
  ImageGenerationOptions,
  ImageOutputOptions,
} from "@loomic/shared";
import { tool } from "langchain";
import { z } from "zod";

import type { LocalClient } from "../../database/user.js";
import { generateImage } from "../../generation/image-generation.js";
import {
  imageRequestFields,
  parseImageRequestOptions,
  validateImageRequestOptions,
} from "../../generation/image-request.js";
import {
  type AvailableModel,
  getAvailableImageModels,
  resolveImageProviderName,
} from "../../generation/providers/registry.js";
import { GenerationError } from "../../generation/utils.js";
import { structuredLogger } from "../../utils/structured-logger.js";
import { getAgentConfigurable } from "../agent-config.js";
import type { ImageVision } from "../image-vision.js";
import { createAsset } from "./asset-service.js";
import { resolveAssetImages } from "./resolve-asset-images.js";

// Keep chat image generation aligned with the direct canvas default. The
// provider registry may also contain official Google/Replicate models; using
// the first registered model would silently route a request to the wrong key.
const DEFAULT_MODEL = "change2pro/image-openai:gpt-image-2";

/**
 * Build the zod schema dynamically from the models available in the registry.
 * Falls back to a plain string field when no providers are registered.
 */
function buildImageGenerateSchema(models: AvailableModel[]) {
  const modelIds = models.map((m) => m.id);
  const defaultModel = modelIds.includes(DEFAULT_MODEL)
    ? DEFAULT_MODEL
    : (modelIds[0] ?? DEFAULT_MODEL);

  const modelDescription = models.length
    ? `Model to use. Available:\n${models.map((m) => `- ${m.id}: ${m.displayName} — ${m.description}${m.supportsGifAnimation ? " (supports animated GIF output)" : ""}${m.optionsProvider ? `; use providerOptions.${m.optionsProvider} for model-specific settings` : ""}`).join("\n")}`
    : "Model identifier (no providers currently registered)";

  // z.enum needs [string, ...string[]], but we may have 0 models at test time.
  const modelField =
    modelIds.length >= 1
      ? z
          .enum(modelIds as [string, ...string[]])
          .default(defaultModel as (typeof modelIds)[number])
          .describe(modelDescription)
      : z.string().default(DEFAULT_MODEL).describe(modelDescription);

  return z
    .object({
      title: z
        .string()
        .min(1)
        .describe(
          "Short descriptive title for the generated image, used as metadata so the image content is understood without re-analysis",
        ),
      prompt: z.string().min(1).describe("Detailed image generation prompt"),
      model: modelField,
      ...imageRequestFields,

      outputFormat: imageRequestFields.outputFormat
        .optional()
        .describe(
          "Output image format. Use GIF only with a model explicitly marked as supporting GIF animation.",
        ),
      inputImages: z
        .array(z.string())
        .optional()
        .describe(
          "Reference images for editing/transformation: imageRef values from list_images/view_images/generate_image, or current input image asset IDs/URLs. GPT Image accepts up to 16 (v2.5 Lowprice: 15), ZHENZHEN Nano Banana and Google models accept up to 14, Flux models accept 1. Imagen 4 and Recraft V3 are text-only.",
        ),
    })
    .strict()
    .superRefine((input, context) => {
      validateImageRequestOptions(input, context);
      if (
        input.outputFormat === "gif" &&
        !models.some(
          (model) =>
            model.id === input.model && model.supportsGifAnimation === true,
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

type ImageGenerateInput = ImageGenerationOptions &
  ImageOutputOptions & {
    title: string;
    prompt: string;
    model: string;
    inputImages?: string[];
  };

type ImageGenerateResult = {
  summary: string;
  title?: string;
  assetId?: string;
  imageUrl?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  error?: string;
  errorCode?: string;
  jobId?: string;
  canvasElementId?: string;
  canvasNodeId?: string;
  canvasInsertError?: string;
  jobType?: "image_generation";
  jobPending?: boolean;
};

/**
 * Optional function to persist a generated image to OSS.
 * Accepts the ephemeral URL and returns a persistent signed URL.
 */
export type PersistImageFn = (
  sourceUrl: string,
  mimeType: string,
  prompt: string,
) => Promise<{ url: string; assetId: string }>;

/**
 * Submit an image generation job and wait for it to complete.
 * Returns the final result: signed_url on success, error on failure.
 */
export type SubmitImageJobFn = (
  input: ImageGenerationOptions &
    ImageOutputOptions & {
      prompt: string;
      title: string;
      model: string;
      inputImages?: string[];
    },
) => Promise<{
  jobId: string;
  canvasElementId?: string;
  canvasNodeId?: string;
  canvasInsertError?: string;
  assetId?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  mimeType?: string;
  error?: string;
  pending?: boolean;
}>;

export async function runImageGenerate(
  initialInput: ImageGenerateInput,
  persistImage?: PersistImageFn,
  submitImageJob?: SubmitImageJobFn,
  attachmentMap?: Record<string, string>,
  config?: unknown,
  localStorageRoot?: string,
): Promise<ImageGenerateResult> {
  const t0 = Date.now();
  let input = initialInput;
  const configurable = getAgentConfigurable(config);
  let supabaseClient: LocalClient | undefined;
  if (configurable.createUserClient && configurable.access_token) {
    supabaseClient = configurable.createUserClient(configurable.access_token);
  }
  const lap = (label: string, extra?: Record<string, unknown>) => {
    structuredLogger.info("image_generate_step", {
      label,
      elapsed_ms: Date.now() - t0,
      ...extra,
    });
  };

  // Resolve assetId references in inputImages to data URIs
  // Supports: 1) attachmentMap (current request), 2) URLs, 3) UUID assetIds (conversation history)
  if (input.inputImages?.length) {
    lap("resolving_asset_images", { count: input.inputImages.length });

    const { resolved, errors } = await resolveAssetImages(
      input.inputImages,
      attachmentMap,
      supabaseClient,
      localStorageRoot,
    );

    if (errors.length > 0) {
      structuredLogger.warn("image_generate_asset_resolution_failed", {
        errorCount: errors.length,
        errors,
      });
    }

    if (resolved.length === 0 && input.inputImages.length > 0) {
      return {
        summary: `No valid input images could be resolved. ${errors.length > 0 ? `Errors: ${errors.map((e) => `${e.assetId.slice(0, 8)}: ${e.error}`).join("; ")}` : "Please provide valid image URLs or select images from the canvas."}`,
        error: "missing_input_images",
      };
    }

    input = { ...input, inputImages: resolved };
    lap("asset_images_resolved", {
      resolved: resolved.length,
      errors: errors.length,
    });
  }

  // Job mode: submit to the local queue and wait for worker to complete
  if (submitImageJob) {
    try {
      lap("job_submit", { model: input.model });
      const jobResult = await submitImageJob({
        prompt: input.prompt,
        title: input.title,
        model: input.model,
        ...parseImageRequestOptions(input),
        ...(input.inputImages ? { inputImages: input.inputImages } : {}),
      });

      if (jobResult.pending) {
        return {
          summary:
            "Image generation continues in the background. It will appear on the canvas when ready. Do not resubmit this request; the user can keep chatting.",
          jobId: jobResult.jobId,
          ...(jobResult.canvasNodeId
            ? { canvasNodeId: jobResult.canvasNodeId }
            : {}),
          ...(jobResult.canvasInsertError
            ? { canvasInsertError: jobResult.canvasInsertError }
            : {}),
          jobType: "image_generation",
          jobPending: true,
        };
      }

      if (jobResult.error) {
        lap("job_failed", { error: jobResult.error });
        return {
          summary: `Image generation failed with model ${input.model}: ${jobResult.error}. Do not automatically retry; let the user decide whether to try again.`,
          error: jobResult.error,
          // Expose jobId so frontend can poll for late-arriving results
          // (worker may still succeed after agent poll timeout)
          jobId: jobResult.jobId,
          ...(jobResult.canvasNodeId
            ? { canvasNodeId: jobResult.canvasNodeId }
            : {}),
          ...(jobResult.canvasInsertError
            ? { canvasInsertError: jobResult.canvasInsertError }
            : {}),
          jobType: "image_generation" as const,
        };
      }
      lap("job_complete", { jobId: jobResult.jobId });

      const result: ImageGenerateResult = {
        summary: `Generated image (${jobResult.width ?? 0}x${jobResult.height ?? 0}) via ${input.model}`,
        title: input.title,
        jobId: jobResult.jobId,
        ...(jobResult.canvasNodeId
          ? { canvasNodeId: jobResult.canvasNodeId }
          : {}),
        ...(jobResult.canvasInsertError
          ? { canvasInsertError: jobResult.canvasInsertError }
          : {}),
        ...(jobResult.canvasElementId
          ? { canvasElementId: jobResult.canvasElementId }
          : {}),
        ...(jobResult.assetId != null ? { assetId: jobResult.assetId } : {}),
        imageUrl: jobResult.imageUrl ?? "",
        mimeType: jobResult.mimeType ?? "image/png",
        ...(jobResult.width != null ? { width: jobResult.width } : {}),
        ...(jobResult.height != null ? { height: jobResult.height } : {}),
      };
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      return {
        summary: `Image generation failed with model ${input.model}: ${message}`,
        error: message,
        ...(error instanceof GenerationError ? { errorCode: error.code } : {}),
      };
    }
  }

  // Direct generation: resolve provider from model ID via registry
  try {
    lap("direct_generate_start", { model: input.model });
    const providerName = resolveImageProviderName(input.model);
    const outputOptions = parseImageRequestOptions(input);
    const result = await generateImage(providerName, {
      prompt: input.prompt,
      model: input.model,
      ...outputOptions,

      ...(input.inputImages?.length ? { inputImages: input.inputImages } : {}),
    });
    lap("direct_generate_done", { width: result.width, height: result.height });

    let imageUrl = result.url;
    let assetId: string | undefined;
    if (persistImage) {
      try {
        const persisted = await persistImage(
          result.url,
          result.mimeType,
          input.prompt,
        );
        imageUrl = persisted.url;
        assetId = persisted.assetId;
        lap("persist_image_done");
      } catch {
        // Fall back to ephemeral URL if upload fails
      }
    }

    if (!assetId && supabaseClient && configurable.workspace_id) {
      try {
        assetId = await createAsset(supabaseClient, {
          workspaceId: configurable.workspace_id,
          ...(configurable.project_id
            ? { projectId: configurable.project_id }
            : {}),
          url: imageUrl,
          mimeType: result.mimeType,
          width: result.width,
          height: result.height,
          title: input.title,
          prompt: input.prompt,
          model: input.model,
          version: 1,
        });
        lap("asset_created", { assetId });
      } catch (error) {
        // Image generation remains successful when asset indexing is unavailable.
        structuredLogger.error("image_generate_asset_record_failed", { error });
      }
    }

    const directResult: ImageGenerateResult = {
      summary: `Generated image (${result.width}x${result.height}) via ${input.model}`,
      title: input.title,
      ...(assetId ? { assetId } : {}),
      imageUrl,
      mimeType: result.mimeType,
      width: result.width,
      height: result.height,
    };
    return directResult;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return {
      summary: `Image generation failed: ${message}`,
      error: message,
      ...(error instanceof GenerationError ? { errorCode: error.code } : {}),
    };
  }
}

export function createImageGenerateTool(deps?: {
  imageVision?: ImageVision;
  localStorageRoot?: string;
  persistImage?: PersistImageFn;
  submitImageJob?: SubmitImageJobFn;
  /** Override for testing — defaults to querying the provider registry. */
  availableModels?: AvailableModel[];
}) {
  const models = deps?.availableModels ?? getAvailableImageModels();

  const modelSummary = models.length
    ? models.map((m) => `${m.displayName} (${m.id})`).join(", ")
    : "No models available";

  return tool(
    async (initialInput: ImageGenerateInput, config) => {
      let input = initialInput;
      const imageVision = deps?.imageVision;
      const attachmentMap = getAgentConfigurable(config).user_attachment_map;
      if (imageVision && input.inputImages?.length) {
        try {
          input = {
            ...input,
            inputImages: await Promise.all(
              input.inputImages.map((ref) =>
                /^(asset|message|canvas|generated):/.test(ref)
                  ? imageVision.resolveReference(ref, config)
                  : ref,
              ),
            ),
          };
        } catch {
          return {
            summary:
              "Reference image could not be read. Use list_images to find an accessible image.",
            error: "missing_input_images",
          };
        }
      }
      const result = await runImageGenerate(
        input,
        deps?.persistImage,
        deps?.submitImageJob,
        attachmentMap,
        config,
        deps?.localStorageRoot,
      );
      return !result.error &&
        (result.assetId || result.imageUrl) &&
        deps?.imageVision
        ? {
            ...result,
            imageRef: deps.imageVision.rememberGenerated(config, {
              ...result,
              prompt: input.prompt,
            }),
          }
        : result;
    },
    {
      name: "generate_image",
      description: `Generate an image using AI. Available models: ${modelSummary}. Returns the generated image URL.`,
      schema: buildImageGenerateSchema(models),
    },
  );
}

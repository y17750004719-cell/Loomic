import sharp from "sharp";

import {
  imageOptionsSchema,
  imageOutputOptionsSchema,
} from "./image-options.js";
import { getImageProvider } from "./providers/registry.js";
import type {
  GeneratedImage,
  ImageGenerateParams,
  ImageProvider,
} from "./types.js";
import { GenerationError, downloadImageBuffer } from "./utils.js";

export async function generateImage(
  providerName: string,
  initialParams: ImageGenerateParams,
): Promise<GeneratedImage> {
  const params = {
    ...initialParams,
    ...imageOptionsSchema.parse(initialParams),
    ...imageOutputOptionsSchema.parse(initialParams),
  };
  const provider = getImageProvider(providerName);
  assertImageOutputFormatSupported(provider, params);
  const image = await provider.generate(params);
  let buffer: Buffer;
  try {
    buffer = await downloadImageBuffer(
      image.url,
      `${providerName}: failed to download generated image`,
    );
  } catch (error) {
    throw new GenerationError(
      providerName,
      "image_download_failed",
      `图片下载失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const { width, height } = await sharp(buffer)
    .metadata()
    .catch((error) => {
      throw new GenerationError(
        providerName,
        "image_download_invalid",
        `下载的图片无法解析：${error instanceof Error ? error.message : String(error)}`,
      );
    });
  if (!width || !height) {
    throw new GenerationError(
      providerName,
      "invalid_output",
      "Generated image has no readable dimensions",
    );
  }

  // Reuse the downloaded bytes when callers persist the image.
  return {
    ...image,
    url: `data:${image.mimeType};base64,${buffer.toString("base64")}`,
    width,
    height,
  };
}

export function assertImageOutputFormatSupported(
  provider: Pick<ImageProvider, "name" | "models" | "validateParams">,
  params: ImageGenerateParams,
): void {
  const model = provider.models.find(
    (candidate) => candidate.id === params.model,
  );
  if (params.outputFormat === "gif" && !model?.supportsGifAnimation) {
    throw new GenerationError(
      provider.name,
      "unsupported_format",
      `GIF animation is not enabled for ${params.model}.`,
    );
  }
  if (
    params.providerOptions &&
    Object.keys(params.providerOptions).length > 0 &&
    !provider.validateParams
  ) {
    throw new GenerationError(
      provider.name,
      "unsupported_option",
      `Provider-specific options are not enabled for ${params.model}.`,
    );
  }
  provider.validateParams?.(params);
}

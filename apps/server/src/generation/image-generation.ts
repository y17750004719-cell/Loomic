import sharp from "sharp";

import { imageOptionsSchema } from "./image-options.js";
import { getImageProvider } from "./providers/registry.js";
import type { GeneratedImage, ImageGenerateParams } from "./types.js";
import { GenerationError, downloadImageBuffer } from "./utils.js";

export async function generateImage(
  providerName: string,
  params: ImageGenerateParams,
): Promise<GeneratedImage> {
  imageOptionsSchema.parse(params);
  const provider = getImageProvider(providerName);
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

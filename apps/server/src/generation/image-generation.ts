import sharp from "sharp";

import { getImageProvider } from "./providers/registry.js";
import type { GeneratedImage, ImageGenerateParams } from "./types.js";
import { GenerationError, downloadImageBuffer } from "./utils.js";

export async function generateImage(
  providerName: string,
  params: ImageGenerateParams,
): Promise<GeneratedImage> {
  const provider = getImageProvider(providerName);
  const image = await provider.generate({
    ...params,
    quality: params.quality ?? "hd",
  });
  const buffer = await downloadImageBuffer(
    image.url,
    `${providerName}: failed to download generated image`,
  );
  const { width, height } = await sharp(buffer).metadata();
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

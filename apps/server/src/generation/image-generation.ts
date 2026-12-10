import sharp from "sharp";

import { sanitizeSvg } from "../lib/svg-sanitizer.js";
import {
  type PreparedImageRequest,
  prepareCanonicalImageRequest,
} from "./image-request-service.js";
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
  const prepared = prepareCanonicalImageRequest(initialParams, {
    providerName,
  });
  return generatePreparedImage(prepared);
}

export async function generatePreparedImage({
  params,
  provider,
  providerName,
}: PreparedImageRequest): Promise<GeneratedImage> {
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
  const isSvg =
    params.outputFormat === "svg" || image.mimeType === "image/svg+xml";
  if (isSvg) {
    try {
      buffer = sanitizeSvg(buffer);
    } catch {
      throw new GenerationError(
        providerName,
        "image_download_invalid",
        "Generated SVG is invalid or contains unsupported content.",
      );
    }
  }
  const metadata: Partial<sharp.Metadata> = await sharp(buffer)
    .metadata()
    .catch((error) => {
      if (isSvg) return {};
      throw new GenerationError(
        providerName,
        "image_download_invalid",
        `下载的图片无法解析：${error instanceof Error ? error.message : String(error)}`,
      );
    });
  const width = metadata.width ?? image.width;
  const height = metadata.height ?? image.height;
  const mimeType = isSvg ? "image/svg+xml" : image.mimeType;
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
    mimeType,
    url: `data:${mimeType};base64,${buffer.toString("base64")}`,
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
  const outputCount = params.n ?? 1;
  const caps = model?.imageCapabilities;
  const maxOutputs = caps?.maxOutputs ?? 1;
  if (
    !Number.isInteger(outputCount) ||
    outputCount < 1 ||
    outputCount > maxOutputs
  )
    throw new GenerationError(
      provider.name,
      "invalid_input",
      `This model supports 1-${maxOutputs} output image(s).`,
    );
  if (
    (params.outputFormat === "gif" || params.outputFormat === "svg") &&
    outputCount !== 1
  )
    throw new GenerationError(
      provider.name,
      "unsupported_option",
      "SVG and GIF output require n=1.",
    );
  if (
    params.outputFormat === "gif" &&
    !(caps?.gif && caps.outputFormats.includes("gif"))
  ) {
    throw new GenerationError(
      provider.name,
      "unsupported_format",
      `GIF animation is not enabled for ${params.model}.`,
    );
  }
  if (
    params.outputFormat === "svg" &&
    !(caps?.svg && caps.outputFormats.includes("svg"))
  ) {
    throw new GenerationError(
      provider.name,
      "unsupported_format",
      `SVG output is not enabled for ${params.model}.`,
    );
  }
  provider.validateParams?.(params);
}

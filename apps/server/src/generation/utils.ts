const KNOWN_RATIOS: Record<string, { width: number; height: number }> = {
  "1:1": { width: 1024, height: 1024 },
  "16:9": { width: 1024, height: 576 },
  "9:16": { width: 576, height: 1024 },
  "4:3": { width: 1024, height: 768 },
  "3:4": { width: 768, height: 1024 },
};

function roundTo64(value: number): number {
  return Math.round(value / 64) * 64;
}

/**
 * GPT-Image 2.5 constraint: total pixels must be ≤ 8.3 MP (8,294,400 pixels).
 * Auto-scale down if the initial dimensions exceed this limit.
 */
const MAX_TOTAL_PIXELS = 8_294_400; // 8.3 MP

export function aspectRatioToDimensions(
  aspectRatio: string,
  baseSize = 1024,
): { width: number; height: number } {
  const known = KNOWN_RATIOS[aspectRatio];
  if (known && baseSize === 1024) return known;

  const [wStr, hStr] = aspectRatio.split(":");
  const w = Number(wStr);
  const h = Number(hStr);
  if (!w || !h) return { width: baseSize, height: baseSize };

  const ratio = w / h;
  let width: number, height: number;

  if (ratio >= 1) {
    width = roundTo64(baseSize);
    height = roundTo64(baseSize / ratio);
  } else {
    width = roundTo64(baseSize * ratio);
    height = roundTo64(baseSize);
  }

  // Auto-scale down if exceeding 8.3 MP limit
  const totalPixels = width * height;
  if (totalPixels > MAX_TOTAL_PIXELS) {
    const scaleFactor = Math.sqrt(MAX_TOTAL_PIXELS / totalPixels);
    width = Math.floor((width * scaleFactor) / 64) * 64;
    height = Math.floor((height * scaleFactor) / 64) * 64;
    console.warn(
      `[aspectRatioToDimensions] Downscaled from ${baseSize}px base (${totalPixels.toLocaleString()} pixels) to ${width}x${height} (${(width * height).toLocaleString()} pixels) to fit 8.3 MP limit`,
    );
  }

  return { width, height };
}

/**
 * Fetches a resource from a URL (or data URI) and returns its base64
 * representation and MIME type. Used by Google providers to convert
 * input images/media into inline_data format.
 */
export async function fetchAsBase64(
  providerName: string,
  url: string,
): Promise<{ data: string; mimeType: string }> {
  // Already a data URI — extract inline.
  if (url.startsWith("data:")) {
    const match = url.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      throw new GenerationError(
        providerName,
        "input_fetch_error",
        `Invalid data URI format: ${url.slice(0, 80)}`,
      );
    }
    const [, mimeType, data] = match;
    if (!mimeType || !data) {
      throw new GenerationError(
        providerName,
        "input_fetch_error",
        "Invalid data URI format",
      );
    }
    return { mimeType, data };
  }

  // HTTP(S) URL — fetch and convert.
  let response: Response;
  try {
    response = await fetch(url);
  } catch (err) {
    throw new GenerationError(
      providerName,
      "input_fetch_error",
      `Failed to fetch input: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (!response.ok) {
    throw new GenerationError(
      providerName,
      "input_fetch_error",
      `Failed to fetch input (HTTP ${response.status}): ${url}`,
    );
  }

  const buffer = await response.arrayBuffer();
  const data = Buffer.from(buffer).toString("base64");
  const mimeType =
    response.headers.get("content-type") ?? "application/octet-stream";

  return { data, mimeType };
}

/** Read a generated image from either a hosted URL or a provider data URL. */
export async function downloadImageBuffer(
  sourceUrl: string,
  failureContext: string,
): Promise<Buffer> {
  if (sourceUrl.startsWith("data:")) {
    const match = sourceUrl.match(/^data:[^;,]+;base64,([a-z0-9+/]+={0,2})$/i);
    if (!match?.[1] || match[1].length % 4 === 1) {
      throw new Error(`${failureContext}: generated image data is invalid.`);
    }
    return Buffer.from(match[1], "base64");
  }

  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(
      `${failureContext}: ${response.status} ${response.statusText}`,
    );
  }
  return Buffer.from(await response.arrayBuffer());
}

export class GenerationError extends Error {
  constructor(
    public readonly provider: string,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "GenerationError";
  }
}

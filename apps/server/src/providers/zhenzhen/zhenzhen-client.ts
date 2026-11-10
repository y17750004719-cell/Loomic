import {
  GenerationError,
  downloadImageBuffer,
} from "../../generation/utils.js";
import { ZHENZHEN_CONFIG } from "./zhenzhen-config.js";

export async function readZhenzhenResponse(
  response: Response,
  apiKey: string,
  provider: string,
  code: string,
): Promise<Record<string, unknown>> {
  if (!response.ok) {
    const detail = (await response.text())
      .replaceAll(apiKey, "[redacted]")
      .slice(0, 2000);
    throw new GenerationError(
      provider,
      code,
      `ZHENZHEN API error (HTTP ${response.status}): ${detail}`,
    );
  }
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new GenerationError(
      provider,
      code,
      "ZHENZHEN returned an invalid response.",
    );
  return body as Record<string, unknown>;
}

export async function uploadZhenzhenReference(
  source: string,
  options: { apiKey: string; provider: string; fetchImpl: typeof fetch },
): Promise<string> {
  if (!source.startsWith("data:")) return source;
  const mimeType = /^data:([^;,]+);base64,/.exec(source)?.[1];
  if (!mimeType || !/^(image|video)\//.test(mimeType))
    throw new GenerationError(
      options.provider,
      "input_fetch_error",
      "Invalid reference media data.",
    );
  const buffer = await downloadImageBuffer(
    source,
    "Invalid reference media data",
  );
  if (buffer.length > 50 * 1024 * 1024)
    throw new GenerationError(
      options.provider,
      "invalid_input",
      "ZHENZHEN reference media must not exceed 50MB.",
    );
  const form = new FormData();
  const extension = mimeType === "image/jpeg" ? "jpg" : mimeType.split("/")[1];
  form.append(
    "file",
    new Blob([new Uint8Array(buffer)], { type: mimeType }),
    `reference.${extension}`,
  );
  const response = await options.fetchImpl(
    `${ZHENZHEN_CONFIG.baseUrl}/files/upload`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${options.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
    },
  );
  const body = await readZhenzhenResponse(
    response,
    options.apiKey,
    options.provider,
    "input_fetch_error",
  );
  if (typeof body.url !== "string" || !/^https?:\/\//i.test(body.url))
    throw new GenerationError(
      options.provider,
      "input_fetch_error",
      "ZHENZHEN upload returned no media URL.",
    );
  return body.url;
}

import { z } from "zod";
import type { ProviderConnection } from "../../config/env.js";
import { resolveConnectionFetch } from "../../net/outbound-proxy.js";

export function buildMidjourneyEndpoint(
  baseUrl: string,
  speedMode: string,
  subPath: string,
) {
  const base = new URL(baseUrl);
  if (
    !["http:", "https:"].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw new Error("Midjourney 地址无效。");
  base.pathname = `${base.pathname.replace(/\/+$/, "").replace(/(?:\/mj-(?:fast|relax|turbo))?\/mj$/, "")}${speedMode === "default" ? "" : `/mj-${speedMode}`}/mj/${subPath.replace(/^\/+/, "")}`;
  return base.href;
}
const receipt = z.object({
  code: z.number(),
  result: z.unknown().optional(),
  description: z.string().nullish(),
  properties: z.record(z.string(), z.unknown()).nullable().optional(),
});
export class MidjourneyClient {
  constructor(
    readonly connection: ProviderConnection,
    readonly speedMode = connection.midjourneyConfig?.defaultSpeedMode ??
      "default",
    readonly fetchImpl: typeof fetch = resolveConnectionFetch(connection.proxy),
  ) {}
  redact(value: string) {
    return this.connection.apiKey
      ? value.split(this.connection.apiKey).join("[redacted]")
      : value;
  }
  async request(
    path: string,
    body?: unknown,
    signal?: AbortSignal,
    timeoutMs = 25_000,
  ) {
    try {
      const response = await this.fetchImpl(
        buildMidjourneyEndpoint(this.connection.baseUrl, this.speedMode, path),
        {
          method: body === undefined ? "GET" : "POST",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            ...(this.connection.midjourneyConfig?.authMode === "mj-api-secret"
              ? { "mj-api-secret": this.connection.apiKey ?? "" }
              : { Authorization: `Bearer ${this.connection.apiKey ?? ""}` }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
            : AbortSignal.timeout(timeoutMs),
        },
      );
      if (!response.ok)
        throw Object.assign(new Error(`Midjourney HTTP ${response.status}`), {
          statusCode: response.status,
        });
      return (await response.json()) as unknown;
    } catch (error) {
      if (signal?.aborted) throw error;
      throw Object.assign(
        new Error(
          this.redact(
            error instanceof Error ? error.message : "Midjourney 网络不可达。",
          ),
        ),
        {
          statusCode: (error as { statusCode?: number }).statusCode,
          code: "provider_query_network_error",
          cause: error,
        },
      );
    }
  }
  async submitImagine(
    body: { prompt: string; base64Array: string[]; botType: string },
    signal?: AbortSignal,
  ) {
    return receipt.parse(
      await this.request("submit/imagine", body, signal, 120_000),
    );
  }
  async submitAction(
    body: { taskId: string; customId: string; chooseSameChannel: true },
    signal?: AbortSignal,
  ) {
    return receipt.parse(
      await this.request("submit/action", body, signal, 120_000),
    );
  }
  async submitModal(
    body: { taskId: string; prompt: string; maskBase64?: string },
    signal?: AbortSignal,
  ) {
    return receipt.parse(
      await this.request("submit/modal", body, signal, 120_000),
    );
  }
  async uploadDiscordImages(base64Array: string[], signal?: AbortSignal) {
    const result = receipt.parse(
      await this.request(
        "submit/upload-discord-images",
        { base64Array },
        signal,
        120_000,
      ),
    );
    if (
      result.code !== 1 ||
      !Array.isArray(result.result) ||
      !result.result.every((v) => typeof v === "string") ||
      result.result.length !== base64Array.length
    )
      throw new Error("Midjourney 参考图换链失败。");
    return result.result as string[];
  }
  async fetchTask(taskId: string, signal?: AbortSignal) {
    return z
      .object({
        status: z.string(),
        progress: z.string().optional().nullable(),
        imageUrl: z.string().optional().nullable(),
        action: z.string().optional().nullable(),
        promptEn: z.string().optional().nullable(),
        failReason: z.string().optional().nullable(),
        buttons: z.array(z.unknown()).optional().nullable(),
        properties: z.record(z.string(), z.unknown()).optional().nullable(),
      })
      .parse(
        await this.request(
          `task/${encodeURIComponent(taskId)}/fetch`,
          undefined,
          signal,
        ),
      );
  }
  async fetchImageSeed(taskId: string, signal?: AbortSignal) {
    const value = await this.request(
      `task/${encodeURIComponent(taskId)}/image-seed`,
      undefined,
      signal,
    );
    const seed =
      typeof value === "object" && value
        ? (value as { result?: unknown }).result
        : value;
    if (!/^\d{1,10}$/.test(String(seed)) || Number(seed) > 4294967295)
      throw new Error("Midjourney 未返回有效 Seed。");
    return Number(seed);
  }
  async testConnection(signal?: AbortSignal) {
    try {
      await this.request("task/list-by-condition", { ids: [] }, signal, 10_000);
    } catch (error) {
      if (
        ![404, 405].includes(
          Number((error as { statusCode?: number }).statusCode),
        )
      )
        throw error;
      await this.request(
        "task/0000000000000000/fetch",
        undefined,
        signal,
        10_000,
      );
    }
    return { ok: true };
  }
}

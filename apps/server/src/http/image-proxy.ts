import type { FastifyInstance } from "fastify";

/**
 * Proxy endpoint for fetching external images server-side, bypassing browser CORS restrictions.
 * Used by the frontend to load generated images into the canvas.
 */
export function registerImageProxyRoute(
  app: FastifyInstance,
  { timeoutMs = 30_000, maxBytes = 25 * 1024 * 1024 } = {},
) {
  const allowedOrigins = buildAllowedOrigins();

  app.get<{
    Querystring: { url: string };
  }>("/api/proxy-image", async (request, reply) => {
    const { url } = request.query;

    if (!url || typeof url !== "string") {
      return reply.status(400).send({ error: "Missing url parameter" });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return reply.status(400).send({ error: "Invalid URL" });
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      return reply
        .status(403)
        .send({ error: "Image URL protocol is not allowed" });
    }

    if (parsedUrl.username || parsedUrl.password) {
      return reply
        .status(403)
        .send({ error: "Image URL credentials are not allowed" });
    }

    if (!isAllowedImageUrl(parsedUrl, allowedOrigins)) {
      return reply.status(403).send({ error: "Domain not allowed" });
    }

    try {
      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        if (response.status === 401) {
          return reply
            .status(401)
            .send({ error: "Image URL authorization expired" });
        }
        if (response.status === 403) {
          return reply
            .status(403)
            .send({ error: "Image URL access was denied" });
        }
        if (response.status === 404) {
          return reply
            .status(404)
            .send({ error: "Image was not found at the source URL" });
        }
        return reply
          .status(502)
          .send({ error: `Image source returned HTTP ${response.status}` });
      }

      const contentType =
        response.headers.get("content-type") ?? "application/octet-stream";
      const tooLarge = () =>
        reply.status(413).send({ error: "Image exceeds size limit" });
      const length = Number(response.headers.get("content-length"));
      if (Number.isInteger(length) && length > maxBytes) {
        void response.body?.cancel().catch(() => undefined);
        return tooLarge();
      }
      const reader = response.body?.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      if (reader) {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
              void reader.cancel().catch(() => undefined);
              return tooLarge();
            }
            chunks.push(value);
          }
        } finally {
          reader.releaseLock();
        }
      } else {
        const bytes = new Uint8Array(await response.arrayBuffer());
        total = bytes.byteLength;
        if (total > maxBytes) return tooLarge();
        chunks.push(bytes);
      }

      return reply
        .header("content-type", contentType)
        .header("cache-control", "private, max-age=300")
        .send(Buffer.concat(chunks, total));
    } catch (error) {
      if (
        error instanceof Error &&
        ["TimeoutError", "AbortError"].includes(error.name)
      ) {
        return reply
          .status(504)
          .send({ error: "Image source request timed out" });
      }
      request.log.warn(
        { error: error instanceof Error ? error.name : "UnknownError" },
        "image proxy upstream request failed",
      );
      return reply.status(502).send({ error: "Failed to fetch image" });
    }
  });
}

type AllowedOrigin = {
  host: string;
  protocol: "http:" | "https:";
  port: string;
};

function buildAllowedOrigins(): AllowedOrigin[] {
  const origins: AllowedOrigin[] = [
    {
      protocol: "https:",
      host: "replicate.delivery",
      port: "443",
    },
    {
      protocol: "https:",
      host: "replicate.com",
      port: "443",
    },
    {
      protocol: "https:",
      host: "pbxt.replicate.delivery",
      port: "443",
    },
  ];

  return origins;
}

function isAllowedImageUrl(url: URL, origins: AllowedOrigin[]): boolean {
  const host = normalizeHost(url.hostname);
  const port = url.port || (url.protocol === "https:" ? "443" : "80");

  return origins.some((origin) => {
    if (origin.protocol !== url.protocol || origin.port !== port) return false;
    return host === origin.host || host.endsWith(`.${origin.host}`);
  });
}

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, "");
}

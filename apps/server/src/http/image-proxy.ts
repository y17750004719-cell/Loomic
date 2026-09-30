import type { FastifyInstance } from "fastify";

/**
 * Proxy endpoint for fetching external images server-side, bypassing browser CORS restrictions.
 * Used by the frontend to load generated images into Excalidraw canvas.
 */
export function registerImageProxyRoute(app: FastifyInstance) {
  const allowedOrigins = buildAllowedOrigins(process.env.SUPABASE_URL);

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
      const response = await fetch(url);
      if (!response.ok) {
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
      const buffer = Buffer.from(await response.arrayBuffer());

      return reply
        .header("content-type", contentType)
        .header("cache-control", "private, max-age=300")
        .send(buffer);
    } catch (error) {
      request.log.warn(
        { error: error instanceof Error ? error.message : String(error) },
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
  kind: "supabase" | "replicate";
};

function buildAllowedOrigins(supabaseUrl: string | undefined): AllowedOrigin[] {
  const origins: AllowedOrigin[] = [
    {
      protocol: "https:",
      host: "replicate.delivery",
      port: "443",
      kind: "replicate",
    },
    {
      protocol: "https:",
      host: "replicate.com",
      port: "443",
      kind: "replicate",
    },
    {
      protocol: "https:",
      host: "pbxt.replicate.delivery",
      port: "443",
      kind: "replicate",
    },
  ];

  if (supabaseUrl) {
    try {
      const configured = new URL(supabaseUrl);
      const port =
        configured.port || (configured.protocol === "https:" ? "443" : "80");
      origins.push({
        protocol: configured.protocol as "http:" | "https:",
        host: normalizeHost(configured.hostname),
        port,
        kind: "supabase",
      });

      // Local Supabase may be configured with any loopback spelling. Keep the
      // configured port, so the proxy cannot be used to scan other local ports.
      if (isLoopbackHost(configured.hostname)) {
        for (const host of ["localhost", "127.0.0.1", "::1"]) {
          origins.push({
            protocol: configured.protocol as "http:" | "https:",
            host,
            port,
            kind: "supabase",
          });
        }
      }
    } catch {
      // Invalid optional configuration is handled by the normal Supabase checks.
    }
  }

  return origins;
}

function isAllowedImageUrl(url: URL, origins: AllowedOrigin[]): boolean {
  const host = normalizeHost(url.hostname);
  const port = url.port || (url.protocol === "https:" ? "443" : "80");

  return origins.some((origin) => {
    if (origin.protocol !== url.protocol || origin.port !== port) return false;
    if (origin.kind === "supabase") {
      if (host !== origin.host) return false;
      // Only signed Storage URLs are accepted for private project assets.
      return (
        url.pathname.includes("/storage/v1/object/sign/") &&
        url.searchParams.has("token")
      );
    }
    return host === origin.host || host.endsWith(`.${origin.host}`);
  });
}

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, "");
}

function isLoopbackHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

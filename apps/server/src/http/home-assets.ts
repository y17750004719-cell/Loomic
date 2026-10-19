import type { FastifyInstance } from "fastify";

import { readLocalAsset } from "../features/uploads/upload-service.js";
import type { AdminSupabaseClient } from "../supabase/admin.js";

type HomeAssetRouteOptions = {
  getAdminClient: () => AdminSupabaseClient;
  localStorageRoot?: string;
};

/**
 * Serve the small set of public home-page seed assets from the private bucket.
 * The path is deliberately restricted so this endpoint cannot become a
 * general-purpose Storage proxy.
 */
export function registerHomeAssetRoute(
  app: FastifyInstance,
  options: HomeAssetRouteOptions,
): void {
  app.get<{ Querystring: { path?: string } }>(
    "/api/home-assets",
    async (request, reply) => {
      const path = request.query.path;
      if (!isHomeAssetPath(path)) {
        return reply.code(404).send({ error: "Home asset not found" });
      }

      try {
        if (options.localStorageRoot) {
          const buffer = await readLocalAsset(
            options.localStorageRoot,
            "project-assets",
            path,
          ).catch(() => null);
          if (!buffer) {
            return reply.code(404).send({ error: "Home asset not found" });
          }

          return reply
            .header("content-type", contentTypeForPath(path))
            .header("cache-control", "public, max-age=3600, immutable")
            .send(buffer);
        }

        const { data, error } = await options
          .getAdminClient()
          .storage.from("project-assets")
          .download(path);

        if (error || !data) {
          return reply.code(404).send({ error: "Home asset not found" });
        }

        return reply
          .header("content-type", data.type || contentTypeForPath(path))
          .header("cache-control", "public, max-age=3600, immutable")
          .send(Buffer.from(await data.arrayBuffer()));
      } catch (error) {
        request.log.error(
          {
            error: error instanceof Error ? error.message : String(error),
            path,
          },
          "home asset download failed",
        );
        return reply
          .code(503)
          .send({ error: "Home assets are temporarily unavailable" });
      }
    },
  );
}

function isHomeAssetPath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.startsWith("home-seeds/") &&
    path.length <= 512 &&
    !path.includes("..") &&
    !path.includes("\\")
  );
}

function contentTypeForPath(path: string): string {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  switch (extension) {
    case "svg":
      return "image/svg+xml";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    default:
      return "application/octet-stream";
  }
}

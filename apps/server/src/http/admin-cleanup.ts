import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";

import { cleanupOrphanedCanvasFiles } from "../features/canvas/canvas-file-cleanup.js";
import type { AdminSupabaseClient } from "../supabase/admin.js";
import type { RequestAuthenticator } from "../supabase/user.js";
import { structuredLogger } from "../utils/structured-logger.js";

export function registerAdminCleanupRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    getAdminClient: () => AdminSupabaseClient;
    adminToken?: string;
    localStorageRoot?: string;
  },
) {
  app.post("/api/admin/cleanup-storage", async (request, reply) => {
    if (!options.adminToken) {
      return reply
        .code(503)
        .send({ success: false, message: "Manual cleanup is disabled." });
    }
    const user = await options.auth.authenticate(request);
    if (!user) {
      return reply
        .code(401)
        .send({ success: false, message: "Authentication required." });
    }
    // Local authentication alone grants no administrative access.
    const token = request.headers["x-loomic-admin-token"];
    const expected = Buffer.from(options.adminToken);
    const supplied = Buffer.from(typeof token === "string" ? token : "");
    if (
      supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)
    ) {
      return reply
        .code(403)
        .send({ success: false, message: "Admin token required." });
    }

    structuredLogger.info("admin_cleanup_triggered", { userId: user.id });
    const startedAt = Date.now();
    try {
      const result = await cleanupOrphanedCanvasFiles(
        options.getAdminClient(),
        options.localStorageRoot,
      );
      const response = {
        success: true,
        ...result,
        failed: result.markedForDeletion - result.deleted,
        duration: Date.now() - startedAt,
      };
      structuredLogger.info("admin_cleanup_completed", {
        userId: user.id,
        ...response,
      });
      return reply.send(response);
    } catch (error) {
      structuredLogger.error("admin_cleanup_failed", {
        userId: user.id,
        error,
      });
      return reply
        .code(500)
        .send({ success: false, message: "Storage cleanup failed." });
    }
  });
}

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser } from "../supabase/user.js";
import { registerUploadRoutes } from "./uploads.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "user@example.test",
  accessToken: "token",
  userMetadata: {},
};

describe("GET /api/local-files/*", () => {
  it("serves local files to an authenticated user", async () => {
    const root = await mkdtemp(join(tmpdir(), "loomic-local-files-"));
    const filePath = join(root, "project-assets", "workspace-1", "thumb.webp");
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, "thumbnail-bytes");

    const authenticate = vi.fn().mockResolvedValue(user);
    const app = Fastify();
    registerUploadRoutes(app, {
      auth: { authenticate } as never,
      localStorageRoot: root,
      uploadService: {} as never,
      viewerService: {} as never,
    });
    await app.ready();

    try {
      const response = await app.inject({
        method: "GET",
        url: "/api/local-files/project-assets/workspace-1/thumb.webp",
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers["content-type"]).toContain("image/webp");
      expect(response.body).toBe("thumbnail-bytes");
      expect(authenticate).toHaveBeenCalledTimes(1);

      authenticate.mockResolvedValueOnce(null);
      const unauthorized = await app.inject({
        method: "GET",
        url: "/api/local-files/project-assets/workspace-1/thumb.webp",
      });
      expect(unauthorized.statusCode).toBe(401);
    } finally {
      await app.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});

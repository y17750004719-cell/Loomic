import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser } from "../../supabase/user.js";
import { createProjectService } from "./project-service.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "member@example.test",
  accessToken: "token",
  userMetadata: {},
};

describe("project thumbnails", () => {
  it("returns signed URLs for private project thumbnail objects", async () => {
    const workspaceQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          id: "workspace-1",
          name: "Workspace",
          owner_user_id: user.id,
          type: "personal",
        },
        error: null,
      }),
    };
    const projectQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: [
          {
            id: "project-1",
            name: "Project",
            slug: "project",
            description: null,
            created_at: "2026-10-17T00:00:00.000Z",
            updated_at: "2026-10-17T00:00:00.000Z",
            workspace_id: "workspace-1",
            thumbnail_path: "workspace-1/project-1/thumbnail.webp",
          },
        ],
        error: null,
      }),
    };
    const canvasQuery = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({
        data: [
          {
            id: "canvas-1",
            name: "Main Canvas",
            is_primary: true,
            project_id: "project-1",
          },
        ],
        error: null,
      }),
    };
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://storage.example.test/signed-thumbnail" },
      error: null,
    });
    const client = {
      from: vi.fn((table: string) => {
        if (table === "workspaces") return workspaceQuery;
        if (table === "projects") return projectQuery;
        return canvasQuery;
      }),
      storage: { from: vi.fn(() => ({ createSignedUrl })) },
    };
    const service = createProjectService({
      createUserClient: vi.fn(() => client as never),
      viewerService: { ensureViewer: vi.fn() },
    });

    const projects = await service.listProjects(user);

    expect(projects[0]?.thumbnailUrl).toBe(
      "https://storage.example.test/signed-thumbnail",
    );
    expect(createSignedUrl).toHaveBeenCalledWith(
      "workspace-1/project-1/thumbnail.webp",
      3600,
    );
  });
});

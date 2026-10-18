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

function fluent(result: unknown) {
  const query = Promise.resolve(result) as Promise<unknown> &
    Record<string, unknown>;
  for (const method of [
    "select",
    "eq",
    "is",
    "order",
    "limit",
    "in",
    "update",
    "maybeSingle",
    "single",
  ]) {
    query[method] = vi.fn(() => query);
  }
  return query;
}

describe("project lifecycle", () => {
  it("creates, updates, archives and lists projects through the service contract", async () => {
    const workspace = {
      id: "workspace-1",
      name: "Workspace",
      owner_user_id: user.id,
      type: "personal",
    };
    const project = {
      id: "project-1",
      name: "New Project",
      slug: "new-project-abc123",
      description: "Description",
      created_at: "2026-10-18T00:00:00.000Z",
      updated_at: "2026-10-18T00:00:00.000Z",
      workspace_id: workspace.id,
      thumbnail_path: null,
    };
    const canvas = {
      id: "canvas-1",
      name: "Main Canvas",
      is_primary: true,
      project_id: project.id,
    };
    const workspaceQuery = fluent({ data: workspace, error: null });
    const projectQuery = fluent({ data: [project], error: null });
    const canvasQuery = fluent({ data: [canvas], error: null });
    const findQuery = fluent({ data: { id: project.id }, error: null });
    const updateQuery = fluent({
      data: { id: project.id },
      error: null,
      count: 1,
    });
    const rpc = vi.fn().mockResolvedValue({
      data: {
        project: { ...project, thumbnail_path: undefined },
        canvas,
      },
      error: null,
    });
    const client = {
      rpc,
      from: vi
        .fn()
        .mockReturnValueOnce(workspaceQuery)
        .mockReturnValueOnce(findQuery)
        .mockReturnValueOnce(updateQuery)
        .mockReturnValueOnce(updateQuery)
        .mockReturnValueOnce(workspaceQuery)
        .mockReturnValueOnce(projectQuery)
        .mockReturnValueOnce(canvasQuery),
      storage: { from: vi.fn(() => ({ createSignedUrl: vi.fn() })) },
    };
    const service = createProjectService({
      createUserClient: () => client as never,
      viewerService: { ensureViewer: vi.fn().mockResolvedValue(undefined) },
    });

    await expect(
      service.createProject(user, {
        name: " New Project ",
        description: " Description ",
      }),
    ).resolves.toMatchObject({ id: project.id, slug: project.slug });
    await service.updateProject(user, project.id, { name: "Renamed" });
    await service.archiveProject(user, project.id);
    await expect(service.listProjects(user)).resolves.toHaveLength(1);
    expect(rpc).toHaveBeenCalledWith(
      "create_project_with_canvas",
      expect.objectContaining({
        p_name: "New Project",
        p_description: "Description",
        p_canvas_name: "Main Canvas",
      }),
    );
  });

  it("saves thumbnails and maps database errors", async () => {
    const projectQuery = fluent({
      data: { workspace_id: "workspace-1" },
      error: null,
    });
    const updateQuery = fluent({ data: null, error: null });
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://signed.test/thumb.webp" },
      error: null,
    });
    const client = {
      from: vi
        .fn()
        .mockReturnValueOnce(projectQuery)
        .mockReturnValueOnce(updateQuery),
      storage: {
        from: vi.fn(() => ({
          upload: vi.fn().mockResolvedValue({ error: null }),
          createSignedUrl,
        })),
      },
    };
    const service = createProjectService({
      createUserClient: () => client as never,
      viewerService: { ensureViewer: vi.fn() },
    });
    await expect(
      service.saveThumbnail(
        user,
        "project-1",
        Buffer.from("thumb"),
        "image/webp",
      ),
    ).resolves.toEqual({ thumbnailUrl: "https://signed.test/thumb.webp" });
    expect(createSignedUrl).toHaveBeenCalledWith(
      "workspace-1/project-1/thumbnail.webp",
      3600,
    );

    const missingService = createProjectService({
      createUserClient: () =>
        ({ from: vi.fn(() => fluent({ data: null, error: null })) }) as never,
      viewerService: { ensureViewer: vi.fn() },
    });
    await expect(
      missingService.getProject(user, "missing"),
    ).rejects.toMatchObject({ code: "project_not_found" });
  });
});

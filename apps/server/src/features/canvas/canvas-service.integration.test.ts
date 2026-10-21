import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_USER_ID, LOCAL_WORKSPACE_ID } from "@loomic/shared";
import { expect, it } from "vitest";

import { buildApp } from "../../app.js";
import { loadServerEnv } from "../../config/env.js";
import { createAdminSupabaseClient } from "../../supabase/admin.js";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

it.skipIf(process.env.LOOMIC_TEST_LOCAL_E2E !== "1")(
  "creates a project without login, saves and reloads local canvas media and settings",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "loomic-local-e2e-"));
    const env = loadServerEnv({ localStorageRoot: root });
    expect(["127.0.0.1", "localhost"]).toContain(
      new URL(env.supabaseUrl as string).hostname,
    );
    const admin = createAdminSupabaseClient(env);
    const app = buildApp({ env });
    let projectId: string | undefined;
    try {
      const viewer = await app.inject({ method: "GET", url: "/api/viewer" });
      expect(viewer.statusCode).toBe(200);
      expect(viewer.json()).toMatchObject({
        profile: { id: LOCAL_USER_ID },
        workspace: { id: LOCAL_WORKSPACE_ID },
      });
      const created = await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { name: "Local storage integration test" },
      });
      expect(created.statusCode, created.body).toBe(201);
      const project = created.json().project;
      projectId = project.id;
      const canvasId = project.primaryCanvas.id;
      const saved = await app.inject({
        method: "PUT",
        url: `/api/canvases/${canvasId}`,
        payload: {
          content: {
            elements: [],
            appState: {},
            files: {
              test: {
                id: "test",
                mimeType: "image/png",
                dataURL: `data:image/png;base64,${PNG}`,
              },
            },
          },
        },
      });
      expect(saved.statusCode, saved.body).toBe(200);
      const loaded = await app.inject({
        method: "GET",
        url: `/api/canvases/${canvasId}`,
      });
      expect(loaded.statusCode).toBe(200);
      const file = loaded.json().canvas.content.files.test;
      expect(file.storageUrl).toContain("/api/local-files/");
      const image = await app.inject({
        method: "GET",
        url: new URL(file.storageUrl).pathname,
      });
      expect(image.statusCode).toBe(200);
      expect(image.rawPayload.toString("base64")).toBe(PNG);
      const persisted = await admin
        .from("canvases")
        .select("content")
        .eq("id", canvasId)
        .single();
      expect(persisted.error).toBeNull();
      expect(JSON.stringify(persisted.data)).not.toContain("base64");
      const settings = await app.inject({
        method: "GET",
        url: "/api/workspace/settings",
      });
      expect(settings.statusCode, settings.body).toBe(200);
      const skills = await app.inject({ method: "GET", url: "/api/skills" });
      expect(skills.statusCode, skills.body).toBe(200);
    } finally {
      await app.close();
      if (projectId) {
        const { error } = await admin
          .from("projects")
          .delete()
          .eq("id", projectId);
        expect(error, "test project cleanup").toBeNull();
      }
      await rm(root, { recursive: true, force: true });
    }
  },
  30_000,
);

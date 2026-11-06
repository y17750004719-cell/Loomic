import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_USER_ID, LOCAL_WORKSPACE_ID } from "@loomic/shared";
import { expect, it } from "vitest";

import { buildApp } from "../../app.js";
import { loadServerEnv } from "../../config/env.js";
import { closeSqlite } from "../../database/sqlite-connection.js";
import { createLocalClient } from "../../local-client.js";
import { writeLocalAsset } from "../uploads/upload-service.js";
import { insertImageElement } from "./canvas-element-writer.js";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

it("creates a project without login, saves and reloads local canvas media and settings", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-local-e2e-"));
  const env = loadServerEnv({
    dataRoot: join(root, "database"),
    localStorageRoot: root,
  });
  const admin = createLocalClient(env);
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

    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/projects/${projectId}`,
    });
    expect(deleted.statusCode, deleted.body).toBe(204);
    expect(
      (await app.inject({ method: "GET", url: "/api/projects" })).json()
        .projects,
    ).toEqual([]);
    expect(
      (
        await app.inject({
          method: "GET",
          url: new URL(file.storageUrl).pathname,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "GET", url: "/api/trash" })).json().items,
    ).toContainEqual(
      expect.objectContaining({ table: "projects", id: projectId }),
    );

    const restored = await app.inject({
      method: "POST",
      url: `/api/trash/projects/${projectId}/restore`,
    });
    expect(restored.statusCode, restored.body).toBe(204);
    expect(
      (await app.inject({ method: "GET", url: "/api/projects" })).json()
        .projects,
    ).toHaveLength(1);

    const purged = await app.inject({
      method: "DELETE",
      url: `/api/projects/${projectId}?permanent=true`,
    });
    expect(purged.statusCode, purged.body).toBe(204);
    expect(
      (
        await app.inject({
          method: "GET",
          url: new URL(file.storageUrl).pathname,
        })
      ).statusCode,
    ).toBe(404);
    projectId = undefined;
  } finally {
    await app.close();
    if (projectId) {
      const { error } = await admin
        .from("projects")
        .delete()
        .eq("id", projectId);
      expect(error, "test project cleanup").toBeNull();
    }
    closeSqlite(env.dataRoot);
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

it("saves and reopens a backend-inserted image larger than the upload limit", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-generated-canvas-"));
  const env = loadServerEnv({
    dataRoot: join(root, "database"),
    localStorageRoot: root,
  });
  const admin = createLocalClient(env);
  const app = buildApp({ env });
  try {
    const created = await app.inject({
      method: "POST",
      url: "/api/projects",
      payload: { name: "Generated image persistence" },
    });
    expect(created.statusCode, created.body).toBe(201);
    const canvasId = created.json().project.primaryCanvas.id;
    const objectPath = `${LOCAL_WORKSPACE_ID}/generated/large.png`;
    const bytes = Buffer.concat([
      Buffer.from(PNG, "base64"),
      Buffer.alloc(10 * 1024 * 1024),
    ]);
    await writeLocalAsset(root, "project-assets", objectPath, bytes);
    const inserted = await insertImageElement(admin, {
      canvasId,
      objectPath,
      width: 2432,
      height: 3264,
      mimeType: "image/png",
    });

    for (let cycle = 0; cycle < 2; cycle++) {
      const loaded = await app.inject({
        method: "GET",
        url: `/api/canvases/${canvasId}`,
      });
      expect(loaded.statusCode, loaded.body).toBe(200);
      const canvas = loaded.json().canvas;
      expect(canvas.content.elements).toEqual([
        expect.objectContaining({ id: inserted.elementId }),
      ]);
      const file = Object.values(canvas.content.files)[0] as {
        dataURL: string;
        storageUrl: string;
      };
      expect(file.dataURL).toBe(`oss://project-assets/${objectPath}`);
      const image = await app.inject({
        method: "GET",
        url: new URL(file.storageUrl).pathname,
      });
      expect(image.statusCode).toBe(200);
      expect(image.rawPayload.equals(bytes)).toBe(true);
      const saved = await app.inject({
        method: "PUT",
        url: `/api/canvases/${canvasId}`,
        payload: { content: canvas.content, expectedVersion: canvas.version },
      });
      expect(saved.statusCode, saved.body).toBe(200);
      const persisted = await admin
        .from("canvases")
        .select("content")
        .eq("id", canvasId)
        .single();
      expect(JSON.stringify(persisted.data)).not.toContain("base64");
    }
  } finally {
    await app.close();
    closeSqlite(env.dataRoot);
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

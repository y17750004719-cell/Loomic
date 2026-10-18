import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import Fastify from "fastify";
import { expect, it } from "vitest";

import { registerCanvasRoutes } from "../../http/canvases.js";
import { createUserSupabaseClientFactory } from "../../supabase/user.js";
import { createCanvasService } from "./canvas-service.js";

const TEST_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}

it.skipIf(process.env.LOOMIC_TEST_CANVAS_RLS !== "1")(
  "saves through HTTP, uploads to private Storage, and reloads new and legacy files",
  async () => {
    const url = requiredEnv("SUPABASE_URL");
    expect(new URL(url).hostname).toBe("127.0.0.1");
    const admin = createClient(url, requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false },
    });
    const publicClient = createClient(url, requiredEnv("SUPABASE_ANON_KEY"), {
      auth: { persistSession: false },
    });
    const email = `canvas-save-${randomUUID()}@example.test`;
    const password = randomUUID();
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (created.error || !created.data.user)
      throw created.error ?? new Error("Test user creation failed");
    const userId = created.data.user.id;
    const paths: string[] = [];
    const app = Fastify();
    let cleanupError: unknown;
    try {
      const login = await publicClient.auth.signInWithPassword({
        email,
        password,
      });
      if (login.error || !login.data.session)
        throw login.error ?? new Error("Test sign-in failed");
      const accessToken = login.data.session.access_token;
      const workspace = await admin
        .from("workspaces")
        .select("id")
        .eq("owner_user_id", userId)
        .single();
      if (workspace.error) throw workspace.error;
      const project = await admin
        .from("projects")
        .insert({
          workspace_id: workspace.data.id,
          name: "Canvas save test",
          slug: randomUUID(),
        })
        .select("id")
        .single();
      if (project.error) throw project.error;
      const canvas = await admin
        .from("canvases")
        .insert({ project_id: project.data.id, name: "Canvas save test" })
        .select("id")
        .single();
      if (canvas.error) throw canvas.error;
      const canvasId = canvas.data.id;
      const createUserClient = createUserSupabaseClientFactory({
        supabaseUrl: url,
        supabaseAnonKey: requiredEnv("SUPABASE_ANON_KEY"),
      });
      await registerCanvasRoutes(app, {
        auth: {
          authenticate: async () => ({
            accessToken,
            email,
            id: userId,
            userMetadata: {},
          }),
        },
        canvasService: createCanvasService({
          createUserClient,
          logger: app.log,
        }),
      });
      const path = `${workspace.data.id}/canvas-files/${canvasId}/test.png`;
      paths.push(path);
      const response = await app.inject({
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
                dataURL: `data:image/png;base64,${TEST_PNG_BASE64}`,
              },
            },
          },
        },
      });
      expect(response.statusCode).toBe(200);
      const saved = await admin
        .from("canvases")
        .select("content")
        .eq("id", canvasId)
        .single();
      expect(saved.error).toBeNull();
      expect(saved.data?.content.files.test.dataURL).toBe(
        `oss://project-assets/${path}`,
      );
      const loaded = await app.inject({
        method: "GET",
        url: `/api/canvases/${canvasId}`,
      });
      expect(loaded.statusCode).toBe(200);
      const image = await fetch(
        loaded.json().canvas.content.files.test.storageUrl,
      );
      expect(image.status).toBe(200);
      expect(Buffer.from(await image.arrayBuffer()).toString("base64")).toBe(
        TEST_PNG_BASE64,
      );

      const legacyPath = `canvas-files/${canvasId}/legacy.png`;
      paths.push(legacyPath);
      const memberClient = createUserClient(accessToken);
      const legacy = await memberClient.storage
        .from("project-assets")
        .upload(legacyPath, Buffer.from("legacy"), {
          contentType: "image/png",
        });
      expect(legacy.error).toBeNull();
      const legacySave = await app.inject({
        method: "PUT",
        url: `/api/canvases/${canvasId}`,
        payload: {
          content: {
            elements: [],
            appState: {},
            files: {
              legacy: { dataURL: `oss://project-assets/${legacyPath}` },
            },
          },
        },
      });
      expect(legacySave.statusCode).toBe(200);
      const legacyLoad = await app.inject({
        method: "GET",
        url: `/api/canvases/${canvasId}`,
      });
      const legacyImage = await fetch(
        legacyLoad.json().canvas.content.files.legacy.storageUrl,
      );
      expect(legacyImage.status).toBe(200);
      expect(await legacyImage.text()).toBe("legacy");
    } finally {
      await app.close();
      if (paths.length) {
        const removed = await admin.storage
          .from("project-assets")
          .remove(paths);
        if (removed.error) cleanupError = removed.error;
      }
      const deleted = await admin.auth.admin.deleteUser(userId);
      if (deleted.error && !cleanupError) cleanupError = deleted.error;
    }
    if (cleanupError) throw cleanupError;
  },
  15000,
);

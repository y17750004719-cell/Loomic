import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_WORKSPACE_ID } from "@loomic/shared";
import { expect, it } from "vitest";

import { loadServerEnv } from "../../config/env.js";
import { createAdminSupabaseClient } from "../../supabase/admin.js";
import {
  createLocalRequestAuthenticator,
  createUserSupabaseClientFactory,
} from "../../supabase/user.js";
import { createViewerService } from "../bootstrap/ensure-user-foundation.js";
import { createProjectService } from "../projects/project-service.js";
import { writeLocalAsset } from "../uploads/upload-service.js";

const enabled = process.env.LOOMIC_TEST_ASSET_CLEANUP === "1";

it.skipIf(!enabled).each(["local", "storage"] as const)(
  "archives a project and preserves shared and chat assets using %s files",
  async (mode) => {
    const root = await mkdtemp(join(tmpdir(), "loomic-cleanup-integration-"));
    const env = loadServerEnv({ localStorageRoot: root });
    expect(["127.0.0.1", "localhost"]).toContain(
      new URL(env.supabaseUrl as string).hostname,
    );
    const admin = createAdminSupabaseClient(env);
    const user = await createLocalRequestAuthenticator().authenticate({
      headers: {},
    });
    if (!user) throw new Error("Local user unavailable");
    const viewerService = createViewerService({ getAdminClient: () => admin });
    const service = createProjectService({
      createUserClient: createUserSupabaseClientFactory(env),
      getAdminClient: () => admin,
      viewerService,
      ...(mode === "local" ? { localStorageRoot: root } : {}),
    });
    const projects: string[] = [];
    const assets = Array.from({ length: 4 }, () => ({
      id: randomUUID(),
      workspace_id: LOCAL_WORKSPACE_ID,
      bucket: "project-assets",
      object_path: `${LOCAL_WORKSPACE_ID}/generated/${randomUUID()}.png`,
    }));
    const [own, shared, chat, recovered] = assets;
    if (!own || !shared || !chat || !recovered)
      throw new Error("Missing fixtures");
    let pathOnly = "";
    try {
      const a = await service.createProject(user, {
        name: "Asset cleanup integration A",
      });
      projects.push(a.id);
      const b = await service.createProject(user, {
        name: "Asset cleanup integration B",
      });
      projects.push(b.id);
      const aCanvas = a.primaryCanvas?.id;
      const bCanvas = b.primaryCanvas?.id;
      if (!aCanvas || !bCanvas) throw new Error("Missing test canvas");
      pathOnly = `${LOCAL_WORKSPACE_ID}/canvas-files/${aCanvas}/unregistered.png`;
      expect(
        (await admin.from("asset_objects").insert(assets)).error,
      ).toBeNull();
      for (const objectPath of [
        ...assets.map((asset) => asset.object_path),
        pathOnly,
      ]) {
        if (mode === "local")
          await writeLocalAsset(
            root,
            "project-assets",
            objectPath,
            Buffer.from("test"),
          );
        else
          expect(
            (
              await admin.storage
                .from("project-assets")
                .upload(objectPath, Buffer.from("test"))
            ).error,
          ).toBeNull();
      }
      expect(
        (
          await admin
            .from("canvases")
            .update({
              content: {
                elements: assets.map((asset) => ({ assetId: asset.id })),
                files: {
                  pathOnly: { dataURL: `oss://project-assets/${pathOnly}` },
                },
              },
            })
            .eq("id", aCanvas)
        ).error,
      ).toBeNull();
      expect(
        (
          await admin
            .from("canvases")
            .update({
              content: { elements: [{ assetId: shared.id }] },
              recovered_files: {
                recovered: {
                  dataURL: `oss://project-assets/${recovered.object_path}`,
                },
              },
            })
            .eq("id", bCanvas)
        ).error,
      ).toBeNull();
      const session = await admin
        .from("chat_sessions")
        .insert({ canvas_id: aCanvas })
        .select("id")
        .single();
      expect(session.error).toBeNull();
      expect(
        (
          await admin.from("chat_messages").insert({
            session_id: session.data?.id as string,
            role: "user",
            content: `Use ${chat.id}`,
          })
        ).error,
      ).toBeNull();

      await service.archiveProject(user, a.id);
      const remaining = await admin
        .from("asset_objects")
        .select("id")
        .in(
          "id",
          assets.map((asset) => asset.id),
        );
      expect(remaining.error).toBeNull();
      expect(remaining.data?.map((asset) => asset.id).sort()).toEqual(
        [shared.id, chat.id, recovered.id].sort(),
      );
      for (const objectPath of [own.object_path, pathOnly]) {
        if (mode === "local")
          await expect(
            readFile(join(root, "project-assets", objectPath)),
          ).rejects.toMatchObject({ code: "ENOENT" });
        else
          expect(
            (await admin.storage.from("project-assets").download(objectPath))
              .error,
          ).not.toBeNull();
      }
      for (const asset of [shared, chat, recovered]) {
        if (mode === "local")
          await expect(
            readFile(join(root, "project-assets", asset.object_path), "utf8"),
          ).resolves.toBe("test");
        else
          expect(
            (
              await admin.storage
                .from("project-assets")
                .download(asset.object_path)
            ).error,
          ).toBeNull();
      }
    } finally {
      if (mode === "storage")
        await admin.storage
          .from("project-assets")
          .remove([
            ...assets.map((asset) => asset.object_path),
            ...(pathOnly ? [pathOnly] : []),
          ]);
      expect(
        (
          await admin
            .from("asset_objects")
            .delete()
            .in(
              "id",
              assets.map((asset) => asset.id),
            )
        ).error,
      ).toBeNull();
      if (projects.length)
        expect(
          (await admin.from("projects").delete().in("id", projects)).error,
        ).toBeNull();
      await rm(root, { recursive: true, force: true });
    }
  },
  60_000,
);

it.skipIf(!enabled)(
  "cleans 500 assets across 100 canvases in under 30 seconds",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "loomic-cleanup-performance-"));
    const env = loadServerEnv({ localStorageRoot: root });
    expect(["127.0.0.1", "localhost"]).toContain(
      new URL(env.supabaseUrl as string).hostname,
    );
    const admin = createAdminSupabaseClient(env);
    const user = await createLocalRequestAuthenticator().authenticate({
      headers: {},
    });
    if (!user) throw new Error("Local user unavailable");
    const service = createProjectService({
      createUserClient: createUserSupabaseClientFactory(env),
      getAdminClient: () => admin,
      viewerService: createViewerService({ getAdminClient: () => admin }),
      localStorageRoot: root,
    });
    const project = await service.createProject(user, {
      name: "Asset cleanup benchmark",
    });
    const canvases = Array.from({ length: 99 }, (_, i) => ({
      id: randomUUID(),
      project_id: project.id,
      name: `Canvas ${i}`,
    }));
    const canvasIds = [
      project.primaryCanvas?.id as string,
      ...canvases.map((canvas) => canvas.id),
    ];
    const assets = Array.from({ length: 500 }, (_, i) => ({
      id: randomUUID(),
      workspace_id: LOCAL_WORKSPACE_ID,
      project_id: project.id,
      bucket: "project-assets",
      object_path: `${LOCAL_WORKSPACE_ID}/canvas-files/${canvasIds[Math.floor(i / 5)]}/${i}.png`,
    }));
    try {
      expect((await admin.from("canvases").insert(canvases)).error).toBeNull();
      expect(
        (await admin.from("asset_objects").insert(assets)).error,
      ).toBeNull();
      await Promise.all(
        assets.map((asset) =>
          writeLocalAsset(
            root,
            asset.bucket,
            asset.object_path,
            Buffer.from("test"),
          ),
        ),
      );
      const started = performance.now();
      await service.archiveProject(user, project.id);
      const duration = performance.now() - started;
      console.info(
        `Asset cleanup benchmark: 100 canvases, 500 files, ${Math.round(duration)}ms`,
      );
      expect(duration).toBeLessThan(30_000);
      const remaining = await admin
        .from("asset_objects")
        .select("id")
        .eq("project_id", project.id);
      expect(remaining.error).toBeNull();
      expect(remaining.data).toEqual([]);
      await expect(
        readFile(
          join(root, "project-assets", assets[0]?.object_path as string),
        ),
      ).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      expect(
        (await admin.from("projects").delete().eq("id", project.id)).error,
      ).toBeNull();
      await rm(root, { recursive: true, force: true });
    }
  },
  60_000,
);

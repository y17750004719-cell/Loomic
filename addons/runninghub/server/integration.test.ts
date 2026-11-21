import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Definition, Preview } from "@loomic/addon-runninghub/workflow";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { providerAddons } from "../../../apps/server/src/addons/registry.js";
import { buildApp } from "../../../apps/server/src/app.js";
import { loadServerEnv } from "../../../apps/server/src/config/env.js";
import { createRuntimeProviderConfigStore } from "../../../apps/server/src/config/runtime-provider-config.js";
import {
  backupData,
  restoreData,
} from "../../../apps/server/src/database/maintenance/migration.js";
import {
  closeSqlite,
  getSqlite,
} from "../../../apps/server/src/database/sqlite-connection.js";
import { emptyWorkflowContent } from "../../../apps/server/src/features/canvas/workflow-canvas-service.js";
import { readMp4Metadata } from "../../../apps/server/src/features/jobs/executors/async-video.js";
import { createJobService } from "../../../apps/server/src/features/jobs/job-service.js";
import { createLocalClient } from "../../../apps/server/src/local-client.js";
import { createFileQueue } from "../../../apps/server/src/queue/file-queue.js";
import {
  readLocalAsset,
  writeLocalAsset,
} from "../../../apps/server/src/storage/local-assets.js";
import { executeWorkflow } from "./executor.js";
import { ensureRunningHubSchema } from "./schema.js";

const testWithInstalledAddon = it.skipIf(
  !providerAddons.some((addon) => addon.manifest.id === "runninghub"),
);

testWithInstalledAddon(
  "imports native workflows, persists two slots, resumes partial outputs and fences an ambiguous submission",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "loomic-rh-fixture-"));
    const store = createRuntimeProviderConfigStore(root);
    await store.initialize([]);
    await store.update([
      {
        connectionId: "runninghub",
        baseUrl: "https://www.runninghub.cn",
        apiKey: "fixture-key",
        enabled: true,
      },
    ]);
    const env = loadServerEnv(
      {
        dataRoot: root,
        localStorageRoot: join(root, "media"),
        providerConnections: store.getActiveConnections(),
      },
      {},
    );
    const app = buildApp({ env, providerSettingsStore: store });
    const client = createLocalClient(env);
    const service = createJobService({
      createUserClient: () => client,
      getAdminClient: () => client,
    });
    const ctx = {
      env,
      getAdminClient: () => client,
      jobService: service,
      queueClient: createFileQueue(root),
      assetStorage: {
        read: (bucket: string, path: string) =>
          readLocalAsset(env.localStorageRoot, bucket, path),
        write: (
          bucket: string,
          path: string,
          bytes: Buffer,
          upsert?: boolean,
        ) => writeLocalAsset(env.localStorageRoot, bucket, path, bytes, upsert),
      },
      readMp4Metadata,
      queue: "workflow_run_jobs",
      msgId: 1,
      renewVt: async () => {},
    };
    const graph = {
      "10": { class_type: "LoadImage", inputs: { image: "a.png" } },
      "20": { class_type: "LoadImage", inputs: { image: "b.png" } },
      "30": { class_type: "CLIPTextEncode", inputs: { text: "sky" } },
    };
    const png = await sharp({
      create: { width: 4, height: 4, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    let lost = false;
    let breakDownload = true;
    let uploads = 0;
    let submits = 0;
    let firstDownloads = 0;
    let phase = "QUEUED";
    let cancels = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = new URL(url).pathname;
        if (path === "/a.png" || path === "/b.png") {
          expect(new Headers(init?.headers).has("authorization")).toBe(false);
          expect(init?.redirect).toBe("error");
          if (path === "/b.png" && breakDownload)
            return new Response("", { status: 503 });
          if (path === "/a.png") firstDownloads++;
          return new Response(new Uint8Array(png));
        }
        expect(new Headers(init?.headers).get("authorization")).toBe(
          "Bearer fixture-key",
        );
        if (path.endsWith("getJsonApiFormat"))
          return Response.json({
            code: 0,
            data: { prompt: JSON.stringify(graph) },
          });
        if (path.endsWith("/binary")) {
          uploads++;
          return Response.json({
            code: 0,
            data: {
              fileName: "uploaded.png",
              download_url: "https://www.runninghub.cn/temp",
            },
          });
        }
        if (path.endsWith("/create")) {
          submits++;
          expect(
            JSON.parse(String(init?.body)).nodeInfoList.map(
              (f: { nodeId: string }) => f.nodeId,
            ),
          ).toEqual(["10", "20", "30"]);
          if (lost) throw new TypeError("connection lost");
          return Response.json({
            code: 0,
            data: { taskId: "1980237776367083521" },
          });
        }
        if (path.endsWith("/cancel")) {
          cancels++;
          return Response.json({ code: 0, data: null });
        }
        if (path.endsWith("/query"))
          return Response.json({
            status: phase,
            results: [
              "https://www.runninghub.cn/a.png",
              "https://rh-comfyui01.tos-cn-beijing.volces.com/b.png?signature=fixture",
            ].map((url) => ({ url, outputType: "png" })),
          });
        throw new Error(path);
      }),
    );
    try {
      const post = (path: string, payload: Record<string, unknown>) =>
        app.inject({ method: "POST", url: `/api/runninghub/${path}`, payload });
      const project = (
        await app.inject({
          method: "POST",
          url: "/api/projects",
          payload: { name: "Fixture" },
        })
      ).json().project;
      const source = "1980237776367083521";
      const preview = (await post("preview", { source })).json<Preview>();
      const def = (
        await post("definitions", {
          ...preview,
          name: "人物换背景",
          revision: 0,
        })
      ).json<Definition>();
      expect(def.revision).toBe(1);
      expect(
        (
          await post("definitions", {
            ...preview,
            name: "并发编辑",
            revision: 0,
          })
        ).statusCode,
      ).toBe(409);
      await post("definitions", { ...preview, name: "更新", revision: 1 });
      expect(
        (await app.inject(`/api/runninghub/definitions/${def.id}/1`)).json()
          .name,
      ).toBe("人物换背景");
      const second = (
        await post("preview", { source: "1980237776367083522" })
      ).json<Preview>();
      await post("definitions", {
        ...second,
        name: "另一个工作流",
        revision: 0,
      });
      expect(
        (await app.inject("/api/runninghub/definitions")).json().definitions,
      ).toHaveLength(2);
      const asset = randomUUID();
      await client
        .from("asset_objects")
        .insert({
          id: asset,
          workspace_id: project.workspace.id,
          bucket: "project-assets",
          object_path: "fixture/a.png",
          mime_type: "image/png",
        })
        .select()
        .single();
      await writeLocalAsset(
        env.localStorageRoot,
        "project-assets",
        "fixture/a.png",
        png,
      );
      const [a, b, text] = def.fields;
      assert(a && b && text);
      const values = { [a.slotId]: asset, [b.slotId]: asset };
      const runKey = randomUUID();
      const node = {
        id: "run",
        type: "runninghub-workflow",
        position: { x: 0, y: 0 },
        data: {
          label: "换背景",
          definitionId: def.id,
          revision: 1,
          workflowFields: def.fields,
          runKey,
          status: "queued",
        },
      };
      const edges = [a, b].map((f) => ({
        id: f.slotId,
        source: "input",
        target: "run",
        sourceHandle: "image",
        targetHandle: f.slotId,
      }));
      const url = `/api/workflow-canvases/${project.primaryCanvas.id}`;
      const saveResponse = await app.inject({
        method: "PUT",
        url,
        payload: {
          content: {
            ...emptyWorkflowContent,
            nodes: [
              {
                id: "input",
                type: "image-input",
                position: { x: 0, y: 0 },
                data: { label: "图", assetId: asset },
              },
              node,
            ],
            edges,
          },
        },
      });
      expect(saveResponse.statusCode, saveResponse.body).toBe(200);
      expect((await app.inject(url)).json().canvas.content.edges).toEqual(
        edges,
      );
      const body = {
        definitionId: def.id,
        revision: 1,
        node_id: "run",
        project_id: project.id,
        canvas_id: project.primaryCanvas.id,
        inputs: values,
        idempotency_key: runKey,
      };
      expect(
        (
          await post("run", {
            ...body,
            inputs: { ...values, [a.slotId]: randomUUID() },
          })
        ).statusCode,
      ).toBe(409);
      const created = await post("run", body);
      expect(created.statusCode, created.body).toBe(200);
      const job = created.json().job;
      expect((await post("run", body)).json().job.id).toBe(job.id);
      expect(
        (
          await post("run", {
            ...body,
            inputs: { ...values, [text.slotId]: "changed" },
          })
        ).statusCode,
      ).toBe(409);
      await service.markRunning(job.id);
      await expect(executeWorkflow(job.id, {}, ctx)).rejects.toMatchObject({
        code: "workflow_pending",
      });
      expect(uploads).toBe(1);
      phase = "SUCCESS";
      await expect(executeWorkflow(job.id, {}, ctx)).rejects.toThrow("503");
      expect((await service.getJobAdmin(job.id)).result?.outputs).toHaveLength(
        1,
      );
      closeSqlite(root);
      breakDownload = false;
      const result = await executeWorkflow(job.id, {}, ctx);
      expect(result.outputs).toHaveLength(2);
      expect(submits).toBe(1);
      expect(firstDownloads).toBe(1);
      expect(JSON.stringify(result)).not.toContain("https:");
      await service.markSucceeded(job.id, result);
      lost = true;
      const next = (
        await post("run", { ...body, idempotency_key: randomUUID() })
      ).json().job;
      await service.markRunning(next.id);
      await expect(executeWorkflow(next.id, {}, ctx)).rejects.toMatchObject({
        code: "provider_recovery_unavailable",
      });
      await expect(executeWorkflow(next.id, {}, ctx)).rejects.toMatchObject({
        code: "workflow_pending",
      });
      expect(submits).toBe(2);
      const reopened = (await app.inject(`${url}?recoverJobs=true`)).json()
        .canvas;
      expect(
        reopened.content.nodes.find((n: { id: string }) => n.id === "run").data
          .jobId,
      ).toBe(job.id);
      const cancelLocal = (
        await post("run", { ...body, idempotency_key: randomUUID() })
      ).json().job;
      const cancel = (id: string) =>
        app.inject({ method: "POST", url: `/api/jobs/${id}/cancel` });
      expect((await cancel(cancelLocal.id)).json().job.status).toBe("canceled");
      await executeWorkflow(cancelLocal.id, {}, ctx);
      expect(submits).toBe(2);
      const cancelRemote = (
        await post("run", { ...body, idempotency_key: randomUUID() })
      ).json().job;
      lost = false;
      phase = "RUNNING";
      await service.markRunning(cancelRemote.id);
      await expect(
        executeWorkflow(cancelRemote.id, {}, ctx),
      ).rejects.toMatchObject({ code: "workflow_pending" });
      expect((await cancel(cancelRemote.id)).json().job.status).toBe("running");
      await expect(
        executeWorkflow(cancelRemote.id, {}, ctx),
      ).rejects.toMatchObject({ code: "workflow_pending" });
      phase = "CANCELLED";
      await executeWorkflow(cancelRemote.id, {}, ctx);
      expect((await service.getJobAdmin(cancelRemote.id)).status).toBe(
        "canceled",
      );
      expect(cancels).toBe(1);
      graph["30"].inputs.text = "remote edit";
      const staleSave = await post("definitions", {
        ...preview,
        name: "不应保存",
        revision: 2,
      });
      expect(staleSave.statusCode).toBe(409);
      expect(staleSave.json().message).toContain("远端工作流已更新");
      const outdated = (
        await post("run", { ...body, idempotency_key: randomUUID() })
      ).json().job;
      await service.markRunning(outdated.id);
      await expect(executeWorkflow(outdated.id, {}, ctx)).rejects.toMatchObject(
        {
          code: "invalid_input",
        },
      );
      expect(submits).toBe(3);
      expect(
        (await post("archive", { id: def.id, revision: 2 })).statusCode,
      ).toBe(200);
      expect(
        (await post("run", { ...body, idempotency_key: randomUUID() }))
          .statusCode,
      ).toBe(409);
      expect((await post("run", body)).json().job.id).toBe(job.id);
    } finally {
      vi.unstubAllGlobals();
      await app.close();
      closeSqlite(root);
      await rm(root, { recursive: true, force: true });
    }
  },
);

it("upgrades an existing v1 SQLite database and restores definition revisions from an offline backup", async () => {
  const temp = await mkdtemp(join(tmpdir(), "loomic-rh-migration-"));
  const root = join(temp, "data");
  try {
    ensureRunningHubSchema(getSqlite(root));
    getSqlite(root).exec(
      "DROP TABLE rh_revisions; DROP TABLE rh_definitions; DELETE FROM schema_migrations WHERE version=2; INSERT INTO database_meta VALUES('fixture','kept')",
    );
    closeSqlite(root);
    const db = getSqlite(root);
    ensureRunningHubSchema(db);
    expect(
      db
        .prepare("SELECT value FROM database_meta WHERE key='fixture'")
        .pluck()
        .get(),
    ).toBe("kept");
    db.exec(
      `INSERT INTO rh_definitions VALUES('id','workspace','1980237776367083521',2,1); INSERT INTO rh_revisions VALUES('id',1,'{}'),('id',2,'{}')`,
    );
    closeSqlite(root);
    const backup = await backupData(root, join(temp, "backup"));
    getSqlite(root).exec(
      "DELETE FROM rh_revisions; DELETE FROM rh_definitions",
    );
    await restoreData(root, backup);
    expect(
      getSqlite(root)
        .prepare("SELECT workflow_id,revision,archived FROM rh_definitions")
        .get(),
    ).toEqual({ workflow_id: "1980237776367083521", revision: 2, archived: 1 });
    expect(
      getSqlite(root)
        .prepare("SELECT count(*) FROM rh_revisions")
        .pluck()
        .get(),
    ).toBe(2);
  } finally {
    closeSqlite(root);
    await rm(temp, { recursive: true, force: true });
  }
});

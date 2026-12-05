import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LOCAL_USER_ID,
  LOCAL_WORKSPACE_ID,
  layerDecompositionJobResultSchema,
} from "@loomic/shared";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { buildApp } from "../app.js";
import { loadServerEnv } from "../config/env.js";
import { closeSqlite } from "../database/sqlite-connection.js";
import { emptyWorkflowContent } from "../features/canvas/workflow-canvas-service.js";
import { getExecutor } from "../features/jobs/job-executor.js";
import { createJobService } from "../features/jobs/job-service.js";
import { layerFrameAssets } from "../features/jobs/layer-frame-assets.js";
import { registerAllProviders } from "../generation/providers/register-all.js";
import { clearProviders } from "../generation/providers/registry.js";
import { createLocalClient } from "../local-client.js";
import { createFileQueue } from "../queue/file-queue.js";
import "../features/jobs/executors/image-generation.js";

it("queues, recovers and composites a decomposed frame with idempotent asset writes", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-layer-routes-"));
  const modelId = "seedream-v5.5/layer-decomposition";
  const env = loadServerEnv(
    {
      dataRoot: root,
      providerConnections: [
        {
          enabled: true,
          apiKey: "fixture",
          providerId: "relay",
          connectionId: "layers",
          baseUrl: "https://relay.test/v1",
          protocol: "openai-image",
          capabilities: ["image"],
          models: [modelId, "seedream-v5.5", "doubao-seedream-5-5"],
        },
      ],
    },
    {},
  );
  const app = buildApp({ env });
  try {
    const raw = await sharp(Buffer.from([255, 0, 0, 255, 0, 0, 0, 0]), {
      raw: { width: 2, height: 1, channels: 4 },
    })
      .png()
      .toBuffer();
    const upstream = vi.fn(
      async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
        expect(await new Request(url, init).json()).toMatchObject({
          prompt: "只拆人物和背景",
        });
        return Response.json({
          data: [
            { b64_json: raw.toString("base64") },
            { b64_json: raw.toString("base64") },
          ],
        });
      },
    );
    vi.stubGlobal("fetch", upstream);
    registerAllProviders(env);
    expect(
      (await app.inject("/api/image-models"))
        .json()
        .models.map(({ model }: { model: string }) => model),
    ).toEqual(["seedream-v5.5", "doubao-seedream-5-5"]);
    expect(
      (await app.inject("/api/image-models?imageTools=true")).json().models[0]
        .model,
    ).toBe(modelId);

    const project = (
      await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { name: "Frame fixture" },
      })
    ).json().project;
    const canvasId = project.primaryCanvas.id;
    const form = new FormData();
    form.append("projectId", project.id);
    form.append("canvasId", canvasId);
    form.append(
      "file",
      new Blob([new Uint8Array(raw)], { type: "image/png" }),
      "source.png",
    );
    const body = new Response(form);
    const filed = await app.inject({
      method: "POST",
      url: "/api/uploads",
      headers: { "content-type": body.headers.get("content-type") ?? "" },
      payload: Buffer.from(await body.arrayBuffer()),
    });
    expect(filed.statusCode, filed.body).toBe(201);
    const imageAssetId = filed.json().asset.id;
    const binding = { connectionId: "relay/layers", modelId };
    const settings = await app.inject({
      method: "PUT",
      url: "/api/workspace/settings",
      payload: { imageActions: { decompose: { type: "model", ...binding } } },
    });
    expect(settings.statusCode, settings.body).toBe(200);
    const request = {
      canvasId,
      imageAssetId,
      binding,
      nodeId: "frame",
      sourceNodeId: "source",
      requestId: crypto.randomUUID(),
      note: "  只拆人物和背景  ",
    };
    const url = `/api/workflow-canvases/${canvasId}`;
    const saved = await app.inject({
      method: "PUT",
      url,
      payload: {
        content: {
          ...emptyWorkflowContent,
          nodes: [
            {
              id: "source",
              position: { x: 0, y: 0 },
              type: "image-input",
              data: { assetId: imageAssetId },
            },
            {
              id: "frame",
              position: { x: 100, y: 0 },
              type: "layer-frame",
              data: {
                status: "queued",
                imageAction: {
                  kind: "decompose",
                  sourceNodeId: "source",
                  imageAssetId,
                  requestId: request.requestId,
                  note: "  只拆人物和背景  ",
                },
              },
            },
          ],
        },
      },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const submit = (payload: typeof request) =>
      app.inject({
        method: "POST",
        url: "/api/jobs/layer-decomposition",
        payload,
      });
    const changedNote = await submit({ ...request, note: "只保留人物" });
    expect(changedNote.statusCode, changedNote.body).toBe(409);
    const submitted = await submit(request);
    expect(submitted.statusCode, submitted.body).toBe(201);
    const job = submitted.json().job;
    expect(job.max_attempts).toBe(1);
    expect(
      (await submit({ ...request, note: "只拆人物和背景" })).json().job.id,
    ).toBe(job.id);
    expect((await submit({ ...request, note: "只保留人物" })).statusCode).toBe(
      409,
    );
    expect((await submit({ ...request, nodeId: "other" })).statusCode).toBe(
      409,
    );
    expect(
      (await app.inject(`${url}?recoverJobs=true`)).json().canvas.content
        .nodes[1].data.jobId,
    ).toBe(job.id);
    const admin = createLocalClient(env);
    const jobService = createJobService({
      createUserClient: () => admin,
      getAdminClient: () => admin,
    });
    const run = getExecutor("image_generation");
    if (!run) throw new Error("Missing image executor");
    await jobService.markRunning(job.id);
    const result = layerDecompositionJobResultSchema.parse(
      await run(job.id, job.payload, {
        jobService,
        env,
        queueClient: createFileQueue(root),
        getAdminClient: () => admin,
        queue: "image_generation_jobs",
        msgId: 1,
        renewVt: async () => {},
      }),
    );
    expect(upstream).toHaveBeenCalledOnce();
    expect(result.layers).toHaveLength(2);
    expect(result.layers[0]?.assetId).toBe(result.layers[1]?.assetId);
    const composite = (layers: typeof result.layers) =>
      app.inject({
        method: "POST",
        url: "/api/layer-frames/composite",
        payload: {
          canvasWidth: result.canvasWidth,
          canvasHeight: result.canvasHeight,
          layers,
        },
      });
    const composed = await composite(result.layers);
    expect(composed.statusCode, composed.body).toBe(200);
    expect(composed.json()).toMatchObject({
      assetId: result.composite_asset_id,
      signature: result.composite_signature,
    });
    expect(
      (
        await composite(
          result.layers.map((layer) => ({ ...layer, visible: false })),
        )
      ).json().error.code,
    ).toBe("no_visible_layers");
    const [first] = result.layers;
    if (!first) throw new Error("Missing fixture layer");
    const frameSave = await app.inject({
      method: "PUT",
      url,
      payload: {
        content: {
          ...emptyWorkflowContent,
          nodes: [
            {
              id: "frame",
              position: { x: 100, y: 0 },
              type: "layer-frame",
              data: {
                status: "succeeded",
                layers: result.layers,
                canvasWidth: result.canvasWidth,
                canvasHeight: result.canvasHeight,
                assetId: result.composite_asset_id,
                compositeSignature: result.composite_signature,
              },
            },
          ],
        },
      },
    });
    expect(frameSave.statusCode, frameSave.body).toBe(200);
    const cutout = {
      connectionId: binding.connectionId,
      modelId: "doubao-seedream-5-5",
    };
    const changed = await app.inject({
      method: "PUT",
      url: "/api/workspace/settings",
      payload: {
        imageActions: {
          cutout: { type: "model", ...cutout },
          decompose: { type: "model", ...binding },
        },
      },
    });
    expect(changed.statusCode, changed.body).toBe(200);
    const layerEdit = await app.inject({
      method: "POST",
      url: "/api/jobs/image-region-edit",
      payload: {
        canvasId,
        sourceNodeId: "frame",
        imageAssetId: first.assetId,
        binding: cutout,
        operation: "cutout",
        requestId: crypto.randomUUID(),
      },
    });
    expect(layerEdit.statusCode, layerEdit.body).toBe(201);
    const foreign = layerFrameAssets(admin, env, {
      workspaceId: crypto.randomUUID(),
      userId: job.created_by,
    });
    await expect(foreign.read(first.assetId)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(
      (await composite([{ ...first, assetId: crypto.randomUUID() }]))
        .statusCode,
    ).toBe(403);
  } finally {
    vi.unstubAllGlobals();
    await app.close();
    clearProviders();
    closeSqlite(root);
    await rm(root, { recursive: true, force: true });
  }
});

it("restores a soft-deleted layer asset when the same PNG is written again", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-layer-assets-"));
  try {
    const env = loadServerEnv({ dataRoot: root }, {});
    const client = createLocalClient(env);
    await client.operation("bootstrap_local_viewer");

    const assets = layerFrameAssets(client, env, {
      workspaceId: LOCAL_WORKSPACE_ID,
      userId: LOCAL_USER_ID,
    });
    const png = await sharp(Buffer.from([255, 0, 0, 255]), {
      raw: { width: 1, height: 1, channels: 4 },
    })
      .png()
      .toBuffer();

    const id = await assets.write(png);
    const timestamp = new Date().toISOString();
    const { error } = await client
      .from("asset_objects")
      .update({
        deleted_at: timestamp,
        delete_scheduled_at: timestamp,
        orphaned_at: timestamp,
      })
      .eq("id", id);
    expect(error).toBeNull();
    await expect(assets.read(id)).rejects.toMatchObject({ statusCode: 403 });

    await expect(assets.write(png)).resolves.toBe(id);
    const restored = await client
      .from("asset_objects")
      .select("deleted_at, delete_scheduled_at, orphaned_at")
      .eq("id", id)
      .single();
    expect(restored.error).toBeNull();
    expect(restored.data).toEqual({
      deleted_at: null,
      delete_scheduled_at: null,
      orphaned_at: null,
    });
    await expect(assets.read(id)).resolves.toEqual(png);
  } finally {
    closeSqlite(root);
    await rm(root, { recursive: true, force: true });
  }
});

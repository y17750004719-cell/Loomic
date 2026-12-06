import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOCAL_USER_ID, LOCAL_WORKSPACE_ID } from "@loomic/shared";
import { expect, it } from "vitest";
import {
  collectImages,
  loadImageScope,
} from "../../agent/tools/image-catalog.js";
import { runInspectCanvas } from "../../agent/tools/inspect-canvas.js";
import { loadServerEnv } from "../../config/env.js";
import { closeSqlite } from "../../database/sqlite-connection.js";
import { createLocalClient } from "../../local-client.js";
import { createJobService } from "../jobs/job-service.js";
import { insertGeneratedMedia } from "./generated-media-writer.js";
import { emptyWorkflowContent } from "./workflow-canvas-service.js";

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "loomic-agent-workflow-"));
  const env = loadServerEnv(
    { dataRoot: root, localStorageRoot: join(root, "storage") },
    {},
  );
  const client = createLocalClient(env);
  await client.operation("bootstrap_local_viewer");
  const created = await client.operation("create_project_with_canvas_local", {
    p_user_id: LOCAL_USER_ID,
    p_workspace_id: LOCAL_WORKSPACE_ID,
    p_name: "Agent workflow",
    p_slug: "agent-workflow",
    p_canvas_type: "workflow",
    p_canvas_content: emptyWorkflowContent,
  });
  if (created.error) throw created.error;
  const { canvas } = created.data as { canvas: { id: string } };
  const service = createJobService({
    createUserClient: () => client,
    getAdminClient: () => client,
  });
  const job = async (video = false) =>
    service.createJob(
      { id: LOCAL_USER_ID, accessToken: "local", email: "", userMetadata: {} },
      {
        workspaceId: LOCAL_WORKSPACE_ID,
        canvasId: canvas.id,
        jobType: video ? "video_generation" : "image_generation",
        payload: { prompt: "test" },
      },
    );
  const media = async (video = false) => {
    const objectPath = `${LOCAL_WORKSPACE_ID}/generated/${crypto.randomUUID()}.${video ? "mp4" : "png"}`;
    const { data, error } = await client
      .from("asset_objects")
      .insert({
        workspace_id: LOCAL_WORKSPACE_ID,
        bucket: "project-assets",
        object_path: objectPath,
        mime_type: video ? "video/mp4" : "image/png",
        byte_size: 12,
        created_by: LOCAL_USER_ID,
      })
      .select("id")
      .single();
    if (error || !data) throw error ?? new Error("Missing asset");
    return {
      asset_id: data.id,
      object_path: objectPath,
      signed_url: `http://localhost:3001/api/assets/${data.id}`,
      width: 512,
      height: 512,
      mime_type: video ? "video/mp4" : "image/png",
      ...(video ? { duration_seconds: 4 } : {}),
    };
  };
  const load = async () => {
    const response = await client
      .from("canvases")
      .select("*")
      .eq("id", canvas.id)
      .single();
    if (response.error || !response.data)
      throw response.error ?? new Error("Missing canvas");
    return response.data;
  };
  return {
    client,
    canvasId: canvas.id,
    job,
    media,
    load,
    close: async () => {
      closeSqlite(root);
      await rm(root, { recursive: true, force: true });
    },
  };
}

it("keeps a canceled job's late result off the canvas", async () => {
  const f = await fixture();
  try {
    const job = await f.job();
    const initial = await f.load();
    const { error } = await f.client
      .from("background_jobs")
      .update({ status: "canceled" })
      .eq("id", job.id);
    expect(error).toBeNull();
    await expect(
      insertGeneratedMedia(f.client, f.canvasId, job.id, await f.media(), {}),
    ).resolves.toEqual({});
    expect(await f.load()).toEqual(initial);
  } finally {
    await f.close();
  }
});

it("atomically appends concurrent image/video results once and exposes real image assets to Agent", async () => {
  const f = await fixture();
  try {
    const imageJob = await f.job();
    const videoJob = await f.job(true);
    const image = await f.media();
    const video = {
      ...(await f.media(true)),
      provider_metadata: { taskId: "draft-task" },
    };
    const sourceModel = "ZHENZHEN/z-video:seedance-2.5-standard-t2v";
    const providerOptions = { zhenzhen: { metadata: { draft: true } } };
    const initial = await f.load();
    const [a, b] = await Promise.all([
      insertGeneratedMedia(f.client, f.canvasId, imageJob.id, image, {
        prompt: "penguin",
        model: "test-model",
        ratio: "1:1",
      }),
      insertGeneratedMedia(f.client, f.canvasId, videoJob.id, video, {
        prompt: "dance",
        model: sourceModel,
        provider_options: providerOptions,
        duration: 4,
        resolution: "720p",
      }),
    ]);
    const saved = await f.load();
    expect(saved.version).toBe(initial.version + 2);
    expect(saved.content).toMatchObject({
      format: "loomic-workflow",
      edges: [],
      nodes: [
        {
          id: a.canvas_node_id,
          type: "image-input",
          width: 400,
          height: 400,
          data: {
            assetId: image.asset_id,
            mimeType: "image/png",
            aspectRatio: "1:1",
            origin: "agent",
            status: "succeeded",
            prompt: "penguin",
            outputs: [
              {
                assetId: image.asset_id,
                jobId: imageJob.id,
                width: image.width,
                height: image.height,
                mimeType: "image/png",
                sourceModel: "test-model",
              },
            ],
          },
        },
        {
          id: b.canvas_node_id,
          type: "video-generator",
          data: {
            duration: 4,
            resolution: "720p",
            outputs: [
              {
                assetId: video.asset_id,
                durationSeconds: 4,
                sourceModel,
                providerOptions,
                providerMetadata: { taskId: "draft-task" },
              },
            ],
          },
        },
      ],
    });
    await insertGeneratedMedia(f.client, f.canvasId, imageJob.id, image, {
      prompt: "penguin",
    });
    expect(await f.load()).toEqual(saved);
    const inspected = await runInspectCanvas(f.client, f.canvasId);
    expect(inspected).toMatchObject({ canvasType: "workflow", nodeCount: 2 });
    const session = await f.client
      .from("chat_sessions")
      .insert({ canvas_id: f.canvasId, created_by: LOCAL_USER_ID })
      .select("id")
      .single();
    expect(session.error).toBeNull();
    if (!session.data) throw new Error("Missing session");
    const scope = await loadImageScope(f.client, {
      canvas_id: f.canvasId,
      session_id: session.data.id,
      user_id: LOCAL_USER_ID,
    });
    const catalog = await collectImages(f.client, scope);
    expect(catalog).toHaveLength(1);
    expect(catalog[0]).toMatchObject({
      imageRef: `asset:${image.asset_id}`,
      assetId: image.asset_id,
      source: "canvas",
      description: "penguin",
      width: image.width,
      height: image.height,
    });
    expect(f.client.database.rows("asset_references")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ asset_id: image.asset_id }),
        expect.objectContaining({ asset_id: video.asset_id }),
      ]),
    );
  } finally {
    await f.close();
  }
});

it("keeps the job receipt after node deletion so replay cannot restore deleted results", async () => {
  const f = await fixture();
  try {
    const job = await f.job();
    const image = await f.media();
    const placed = await insertGeneratedMedia(
      f.client,
      f.canvasId,
      job.id,
      image,
      {},
    );
    await f.client
      .from("canvases")
      .update({ content: emptyWorkflowContent })
      .eq("id", f.canvasId);
    expect(
      await insertGeneratedMedia(f.client, f.canvasId, job.id, image, {}),
    ).toEqual(placed);
    expect((await f.load()).content).toEqual(emptyWorkflowContent);
    expect((await f.load()).content).toEqual(emptyWorkflowContent);
  } finally {
    await f.close();
  }
});

it.each(["corrupt", "full"])(
  "preserves media and reports placement failure for a %s canvas",
  async (kind) => {
    const f = await fixture();
    try {
      const job = await f.job();
      const image = await f.media();
      const content =
        kind === "corrupt"
          ? { broken: true }
          : {
              ...emptyWorkflowContent,
              nodes: Array.from({ length: 500 }, (_, index) => ({
                id: `n-${index}`,
                type: "image-input",
                position: { x: index * 10, y: 0 },
                data: { label: "image" },
              })),
            };
      await f.client.from("canvases").update({ content }).eq("id", f.canvasId);
      const before = await f.load();
      const result = await insertGeneratedMedia(
        f.client,
        f.canvasId,
        job.id,
        image,
        {},
      );
      expect(result.canvas_insert_error).toContain("素材已保存");
      expect(await f.load()).toEqual(before);
      expect(
        (
          await f.client
            .from("background_jobs")
            .select("result")
            .eq("id", job.id)
            .single()
        ).data?.result,
      ).toMatchObject({
        asset_id: image.asset_id,
        canvas_insert_error: result.canvas_insert_error,
      });
      expect(f.client.database.rows("asset_objects")).toHaveLength(1);
    } finally {
      await f.close();
    }
  },
);

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { buildApp } from "../../app.js";
import { loadServerEnv } from "../../config/env.js";
import { closeSqlite } from "../../database/sqlite-connection.js";
import { createLocalClient } from "../../local-client.js";
import { emptyWorkflowContent } from "./workflow-canvas-service.js";

it("persists both canvas formats separately and recovers an enqueued workflow task after reopening", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-workflow-"));
  const env = loadServerEnv(
    {
      dataRoot: join(root, "database"),
      localStorageRoot: join(root, "storage"),
    },
    {},
  );
  let app = buildApp({ env });
  try {
    const legacyResponse = await app.inject({
      method: "POST",
      url: "/api/projects",
      payload: { name: "Legacy" },
    });
    const workflowResponse = await app.inject({
      method: "POST",
      url: "/api/projects",
      payload: { name: "Workflow", canvasType: "workflow" },
    });
    expect(legacyResponse.statusCode, legacyResponse.body).toBe(201);
    expect(workflowResponse.statusCode, workflowResponse.body).toBe(201);
    const legacy = legacyResponse.json().project;
    const workflow = workflowResponse.json().project;
    expect(legacy.primaryCanvas.canvasType).toBe("excalidraw");
    expect(workflow.primaryCanvas.canvasType).toBe("workflow");
    const canvasId = workflow.primaryCanvas.id;
    const url = `/api/workflow-canvases/${canvasId}`;
    const loaded = await app.inject({ method: "GET", url });
    expect(loaded.statusCode, loaded.body).toBe(200);
    const initial = loaded.json().canvas;
    expect(initial.content).toEqual(emptyWorkflowContent);
    const graph = {
      ...emptyWorkflowContent,
      nodes: [
        {
          id: "generator",
          type: "image-generator",
          width: 520,
          height: 320,
          position: { x: 10, y: 20 },
          data: {
            label: "生成",
            prompt: "test image",
            outputs: [],
            status: "queued",
          },
        },
        {
          id: "preview",
          type: "image-preview",
          position: { x: 400, y: 20 },
          data: { label: "预览" },
        },
        {
          id: "video",
          type: "video-generator",
          position: { x: 800, y: 20 },
          data: {
            label: "视频",
            prompt: "animate the penguin",
            status: "queued",
            outputs: [],
            duration: 4,
            resolution: "720p",
          },
        },
      ],
      edges: [
        {
          id: "edge",
          source: "generator",
          target: "preview",
          sourceHandle: "image",
          targetHandle: "image",
        },
        {
          id: "video-edge",
          source: "generator",
          target: "video",
          sourceHandle: "image",
          targetHandle: "image",
        },
      ],
      viewport: { x: 30, y: 40, zoom: 0.75 },
    };
    const saved = await app.inject({
      method: "PUT",
      url,
      payload: { content: graph, expectedVersion: initial.version },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(
      (
        await app.inject({
          method: "PUT",
          url,
          payload: { content: graph, expectedVersion: initial.version },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await app.inject({ method: "GET", url: `/api/canvases/${canvasId}` }))
        .statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/canvases/${canvasId}`,
          payload: { content: { elements: [], files: {}, appState: {} } },
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `/api/workflow-canvases/${legacy.primaryCanvas.id}`,
          payload: { content: graph },
        })
      ).statusCode,
    ).toBe(409);
    const legacyLoaded = await app.inject({
      method: "GET",
      url: `/api/canvases/${legacy.primaryCanvas.id}`,
    });
    expect(legacyLoaded.statusCode, legacyLoaded.body).toBe(200);
    expect(legacyLoaded.json().canvas.content.elements).toEqual([]);

    const request = {
      project_id: workflow.id,
      canvas_id: canvasId,
      node_id: "generator",
      prompt: "test image",
      idempotency_key: "workflow-integration-run",
    };
    const queued = await app.inject({
      method: "POST",
      url: "/api/jobs/image-generation",
      payload: request,
    });
    expect(queued.statusCode, queued.body).toBe(201);
    const job = queued.json().job;
    const duplicate = await app.inject({
      method: "POST",
      url: "/api/jobs/image-generation",
      payload: request,
    });
    expect(duplicate.statusCode, duplicate.body).toBe(201);
    expect(duplicate.json().job.id).toBe(job.id);
    const videoRequest = {
      ...request,
      node_id: "video",
      duration: 4,
      resolution: "720p",
      idempotency_key: "workflow-video-run",
      input_images: [
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      ],
    };
    const videoQueued = await app.inject({
      method: "POST",
      url: "/api/jobs/video-generation",
      payload: videoRequest,
    });
    expect(videoQueued.statusCode, videoQueued.body).toBe(201);
    const videoJob = videoQueued.json().job;
    expect(videoJob.payload).toMatchObject({
      node_id: "video",
      duration: 4,
      resolution: "720p",
    });
    const videoDuplicate = await app.inject({
      method: "POST",
      url: "/api/jobs/video-generation",
      payload: videoRequest,
    });
    expect(videoDuplicate.statusCode, videoDuplicate.body).toBe(201);
    expect(videoDuplicate.json().job.id).toBe(videoJob.id);
    await app.close();
    closeSqlite(env.dataRoot);
    app = buildApp({ env });
    const plain = await app.inject({ method: "GET", url });
    expect(plain.json().canvas.content.nodes[0].data.jobId).toBeUndefined();
    expect(
      (await app.inject({ method: "GET", url: `${url}?recoverJobs=invalid` }))
        .statusCode,
    ).toBe(400);
    const reopened = await app.inject({
      method: "GET",
      url: `${url}?recoverJobs=true`,
    });
    expect(reopened.statusCode, reopened.body).toBe(200);
    expect(reopened.json().canvas).toMatchObject({
      version: saved.json().version,
      content: { edges: graph.edges, viewport: graph.viewport },
    });
    expect(reopened.json().canvas.content.nodes[0].data.jobId).toBe(job.id);
    expect(reopened.json().canvas.content.nodes[0]).toMatchObject({
      width: 520,
      height: 320,
    });
    expect(reopened.json().canvas.content.nodes[2].data.jobId).toBe(
      videoJob.id,
    );

    const admin = createLocalClient(env);
    const result = {
      asset_id: "00000000-0000-4000-8000-000000000099",
      width: 64,
      height: 64,
      mime_type: "image/png",
    };
    expect(
      (
        await admin
          .from("background_jobs")
          .update({ status: "succeeded", result })
          .eq("id", job.id)
      ).error,
    ).toBeNull();
    const finished = await app.inject({
      method: "GET",
      url: `/api/jobs/${job.id}`,
    });
    expect(finished.statusCode, finished.body).toBe(200);
    expect(finished.json().job).toMatchObject({ status: "succeeded", result });
  } finally {
    await app.close();
    closeSqlite(env.dataRoot);
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

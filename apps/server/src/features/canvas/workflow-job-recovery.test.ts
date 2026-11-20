import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorkflowCanvasContent } from "@loomic/shared";
import { expect, it, vi } from "vitest";
import { loadServerEnv } from "../../config/env.js";
import { closeSqlite } from "../../database/sqlite-connection.js";
import { createLocalClient } from "../../local-client.js";
import { recoverWorkflowJobs } from "./workflow-job-recovery.js";

vi.mock("../../addons/registry.js", async (importOriginal) => {
  const registry =
    await importOriginal<typeof import("../../addons/registry.js")>();
  return {
    ...registry,
    getNodeDescriptors: () => [
      ...registry.getNodeDescriptors(),
      {
        type: "fixture-workflow",
        jobType: "workflow_run",
        pendingField: "submissionKey",
        idempotencyField: "submissionKey",
      },
    ],
  };
});

it("uses an index to recover the latest task per unresolved node without loading historical payloads", async () => {
  const root = await mkdtemp(join(tmpdir(), "loomic-recovery-"));
  try {
    const client = createLocalClient(
      loadServerEnv(
        { dataRoot: root, localStorageRoot: join(root, "storage") },
        {},
      ),
    );
    const db = client.database.sqlite;
    const insert = db.prepare(
      "INSERT INTO background_jobs(_key, data) VALUES (?, ?)",
    );
    db.transaction(() => {
      for (let index = 0; index < 2000; index++) {
        const id = `historical-${index}`;
        insert.run(
          id,
          JSON.stringify({
            id,
            canvas_id: "canvas",
            job_type: "image_generation",
            created_at: `2026-01-${index}`,
            payload: {
              node_id: "other",
              input_images: ["large-historical-image"],
            },
          }),
        );
      }
      for (const [id, canvas, node, type, date] of [
        ["older", "canvas", "image", "image_generation", "2026-01-01"],
        ["latest", "canvas", "image", "image_generation", "2026-02-01"],
        [
          "wrong-canvas",
          "elsewhere",
          "image",
          "image_generation",
          "2026-03-01",
        ],
        ["wrong-type", "canvas", "image", "video_generation", "2026-03-01"],
        ["video-job", "canvas", "video", "video_generation", "2026-03-01"],
        ["already-stored", "canvas", "done", "image_generation", "2026-03-01"],
      ])
        insert.run(
          id,
          JSON.stringify({
            id,
            canvas_id: canvas,
            job_type: type,
            created_at: date,
            payload: { node_id: node },
          }),
        );
      for (const [id, key, date] of [
        ["fixture-old", "old-run", "2026-02-01"],
        ["fixture-current", "current-run", "2026-03-01"],
        ["fixture-newer-other-run", "other-run", "2026-04-01"],
      ])
        insert.run(
          id,
          JSON.stringify({
            id,
            canvas_id: "canvas",
            job_type: "workflow_run",
            created_at: date,
            payload: { node_id: "fixture-node" },
            idempotency_key: key,
          }),
        );
    })();
    const content: WorkflowCanvasContent = {
      format: "loomic-workflow",
      version: 1,
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [
        {
          id: "image",
          type: "image-generator",
          position: { x: 0, y: 0 },
          data: { label: "image", status: "queued" },
        },
        {
          id: "video",
          type: "video-generator",
          position: { x: 0, y: 0 },
          data: { label: "video", status: "running" },
        },
        {
          id: "no-task",
          type: "image-generator",
          position: { x: 0, y: 0 },
          data: { label: "not queued", status: "queued" },
        },
        {
          id: "known",
          type: "image-generator",
          position: { x: 0, y: 0 },
          data: { label: "known", status: "queued", jobId: "keep-me" },
        },
        {
          id: "idle",
          type: "image-generator",
          position: { x: 0, y: 0 },
          data: { label: "idle", status: "idle" },
        },
        {
          id: "done",
          type: "image-generator",
          position: { x: 0, y: 0 },
          data: {
            label: "done",
            status: "running",
            outputs: [
              {
                id: "output",
                assetId: "asset",
                jobId: "already-stored",
                width: 64,
                height: 64,
                mimeType: "image/png",
                createdAt: "2026-03-01",
              },
            ],
          },
        },
        {
          id: "fixture-node",
          type: "fixture-workflow",
          position: { x: 0, y: 0 },
          data: {
            label: "fixture-node",
            status: "queued",
            submissionKey: "current-run",
          },
        },
      ],
    };
    await recoverWorkflowJobs(client, "canvas", content);
    expect(
      db.prepare("SELECT max(version) AS version FROM schema_migrations").get(),
    ).toEqual({ version: 2 });
    expect(
      content.nodes.map((node) => [node.data.jobId, node.data.status]),
    ).toEqual([
      ["latest", "queued"],
      ["video-job", "running"],
      [undefined, "idle"],
      ["keep-me", "queued"],
      [undefined, "idle"],
      [undefined, "idle"],
      ["fixture-current", "queued"],
    ]);
    const plan = db
      .prepare(`EXPLAIN QUERY PLAN SELECT id FROM background_jobs
      WHERE canvas_id = ? AND json_extract(data, '$.payload.node_id') = ? AND job_type = ?
      AND coalesce(deleted_at, '') = '' ORDER BY created_at DESC, rowid DESC LIMIT 1`)
      .all("canvas", "image", "image_generation");
    expect(JSON.stringify(plan)).toContain(
      "USING INDEX idx_background_jobs_canvas_node_job_recovery",
    );
  } finally {
    closeSqlite(root);
    await rm(root, { recursive: true, force: true });
  }
});

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { FileDatabase, tableRows } from "../../database/file-store.js";
import { createAgentRunMetadataService } from "./agent-run-service.js";

describe("agent run recovery", () => {
  let root: string | undefined;

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = undefined;
  });

  it("marks accepted and running records as interrupted, including hidden project runs", async () => {
    root = await mkdtemp(join(tmpdir(), "loomic-agent-run-recovery-"));
    const database = new FileDatabase(root);
    const client = { database } as never;
    const service = createAgentRunMetadataService({
      getAdminClient: () => client,
    });

    await database.transaction((state) => {
      tableRows(state, "projects").push({
        id: "project-1",
        archived_at: new Date().toISOString(),
        deleted_at: new Date().toISOString(),
      });
      tableRows(state, "canvases").push({
        id: "canvas-1",
        project_id: "project-1",
      });
      tableRows(state, "chat_sessions").push({
        id: "session-1",
        canvas_id: "canvas-1",
      });
      tableRows(state, "agent_runs").push(
        { id: "accepted", session_id: "session-1", status: "accepted" },
        { id: "running", session_id: "session-1", status: "running" },
        { id: "completed", session_id: "session-1", status: "completed" },
      );
    });

    await expect(service.recoverInterruptedRuns()).resolves.toBe(2);
    const runs = await database.transaction((state) => state.agent_runs);
    expect(runs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "accepted",
          status: "failed",
          error_code: "server_restart",
          completed_at: expect.any(String),
        }),
        expect.objectContaining({
          id: "running",
          status: "failed",
          error_code: "server_restart",
        }),
        expect.objectContaining({ id: "completed", status: "completed" }),
      ]),
    );
  });
});

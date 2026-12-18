import { describe, expect, it, vi } from "vitest";
import { mockDbQuery } from "../helpers/mock-db.js";

import { loadWorkspaceSkills } from "../../../apps/server/src/agent/workspace-skills.js";

function query(result: unknown, reject = false) {
  return mockDbQuery(
    result,
    reject ? new Error("join unavailable") : undefined,
  );
}

describe("workspace skills loader", () => {
  it("maps enabled skills and associated files", async () => {
    const canvas = query({
      data: { project: { workspace_id: "workspace-1" } },
    });
    const skills = query({
      data: [
        {
          skill: {
            description: "Demo",
            id: "skill-1",
            name: "Demo",
            skill_content: "# Demo",
            slug: "demo",
          },
        },
        {
          skill: {
            description: "Empty",
            id: "skill-2",
            name: "Empty",
            skill_content: null,
            slug: "empty",
          },
        },
      ],
      error: null,
    });
    const files = query({
      data: [
        {
          content: "print(1)",
          file_path: "scripts/run.py",
          skill_id: "skill-1",
        },
      ],
      error: null,
    });
    const client = {
      from: vi.fn((table: string) =>
        table === "canvases"
          ? canvas
          : table === "workspace_skills"
            ? skills
            : files,
      ),
    } as never;
    await expect(loadWorkspaceSkills(client, "canvas-1")).resolves.toEqual([
      {
        content: "# Demo",
        description: "Demo",
        files: [{ content: "print(1)", path: "scripts/run.py" }],
        name: "demo",
        path: "/workspace-skills/demo/SKILL.md",
      },
    ]);
  });

  it("falls back to two-step canvas resolution and returns empty on missing projects", async () => {
    const joined = query(null, true);
    const canvas = query({ data: { project_id: "project-1" } });
    const project = query({ data: { workspace_id: "workspace-1" } });
    const skills = query({ data: [], error: null });
    let canvasCalls = 0;
    const from = vi.fn((table: string) =>
      table === "canvases"
        ? ++canvasCalls === 1
          ? joined
          : canvas
        : table === "projects"
          ? project
          : skills,
    );
    const client = { from } as never;
    await expect(loadWorkspaceSkills(client, "canvas-1")).resolves.toEqual([]);

    const missingClient = { from: vi.fn(() => query({ data: null })) } as never;
    await expect(
      loadWorkspaceSkills(missingClient, "canvas-1"),
    ).resolves.toEqual([]);
  });
});

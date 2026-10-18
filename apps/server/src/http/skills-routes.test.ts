import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { importSkillFromUrl } from "../features/skills/skill-import-service.js";
import { registerSkillRoutes } from "./skills.js";

vi.mock("../features/skills/skill-import-service.js", () => ({
  SkillImportError: class SkillImportError extends Error {
    code = "unsupported_url";
  },
  importSkillFromUrl: vi.fn(),
}));

const user = {
  accessToken: "token",
  email: "maker@example.com",
  id: "00000000-0000-0000-0000-000000000002",
};
const workspace = {
  id: "00000000-0000-0000-0000-000000000003",
  name: "Maker",
  ownerUserId: user.id,
  type: "personal",
};
const timestamp = "2026-10-18T00:00:00.000Z";
const skill = {
  author: "Maker",
  category: "custom",
  created_at: timestamp,
  created_by: user.id,
  description: "A skill",
  icon_name: null,
  id: "skill-1",
  is_featured: true,
  license: "MIT",
  metadata: { source: "test" },
  name: "Demo Skill",
  package_name: null,
  slug: "demo-skill",
  source: "user",
  source_url: null,
  skill_content: "Do useful work",
  updated_at: timestamp,
  version: "1.0.0",
};
const file = {
  content: "print('ok')",
  created_at: timestamp,
  file_path: "scripts/demo.py",
  id: "file-1",
  mime_type: "text/x-python",
  skill_id: skill.id,
  updated_at: timestamp,
};

type QueryResult = {
  data: unknown;
  error: { code?: string; message: string } | null;
  count?: number;
};

function createClient() {
  const calls: Array<{ table: string; operation: string }> = [];
  const client = {
    calls,
    from(table: string) {
      let operation = "select";
      const result = (): QueryResult => {
        if (table === "skills") {
          if (operation === "maybeSingle" || operation === "single") {
            return { data: skill, error: null };
          }
          return { data: [skill], error: null };
        }
        if (table === "skill_files") return { data: [file], error: null };
        if (table === "workspace_skills") {
          if (operation === "select") {
            return {
              data: [
                {
                  enabled: true,
                  installed_at: timestamp,
                  skill_id: skill.id,
                  skills: skill,
                },
              ],
              error: null,
            };
          }
          return { data: null, error: null, count: 1 };
        }
        return { data: null, error: null };
      };
      const query: Record<string, unknown> = {
        // biome-ignore lint/suspicious/noThenProperty: Supabase queries are PromiseLike.
        then(
          resolve: (value: QueryResult) => unknown,
          reject?: (reason: unknown) => unknown,
        ) {
          return Promise.resolve(result()).then(resolve, reject);
        },
      };
      for (const method of [
        "select",
        "order",
        "eq",
        "in",
        "insert",
        "update",
        "upsert",
        "delete",
      ]) {
        query[method] = (...args: unknown[]) => {
          operation = method;
          calls.push({ table, operation: method });
          return query;
        };
      }
      for (const terminal of ["maybeSingle", "single"]) {
        query[terminal] = () => {
          operation = terminal;
          calls.push({ table, operation: terminal });
          return query;
        };
      }
      return query;
    },
  };
  return client;
}

describe("skill HTTP routes", () => {
  const apps: Fastify.FastifyInstance[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    for (const app of apps.splice(0)) await app.close();
  });

  function setup() {
    const app = Fastify();
    apps.push(app);
    const client = createClient();
    registerSkillRoutes(app, {
      auth: { authenticate: vi.fn(async () => user) } as never,
      createUserClient: () => client as never,
      viewerService: {
        ensureViewer: vi.fn(async () => ({
          membership: {
            role: "owner",
            userId: user.id,
            workspaceId: workspace.id,
          },
          profile: { id: user.id },
          workspace,
        })),
      } as never,
    });
    return { app, client };
  }

  it("serves catalog, detail, files, create, update, and delete flows", async () => {
    const { app, client } = setup();

    expect(
      (await app.inject({ method: "GET", url: "/api/skills" })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "GET", url: `/api/skills/${skill.id}` }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/api/skills/${skill.id}/files`,
        })
      ).statusCode,
    ).toBe(200);

    const created = await app.inject({
      method: "POST",
      url: "/api/skills",
      payload: {
        category: "custom",
        description: "Created skill",
        files: [{ content: "hello", filePath: "README.md" }],
        name: "Created Skill",
        skillContent: "Create something",
      },
    });
    expect(created.statusCode).toBe(201);

    const updated = await app.inject({
      method: "PUT",
      url: `/api/skills/${skill.id}`,
      payload: { description: "Updated skill" },
    });
    expect(updated.statusCode).toBe(200);

    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/skills/${skill.id}`,
    });
    expect(deleted.statusCode).toBe(204);
    expect(client.calls.some((call) => call.operation === "delete")).toBe(true);
  });

  it("imports a skill and manages workspace installation state", async () => {
    vi.mocked(importSkillFromUrl).mockResolvedValue({
      files: [
        {
          content: file.content,
          filePath: file.file_path,
          mimeType: file.mime_type,
        },
      ],
      manifest: {
        author: skill.author,
        description: skill.description,
        license: skill.license,
        metadata: skill.metadata,
        name: skill.name,
        version: skill.version,
      },
      skillContent: skill.skill_content,
      sourceUrl: "https://github.com/example/demo",
    });
    const { app } = setup();

    const imported = await app.inject({
      method: "POST",
      url: "/api/skills/import",
      payload: { url: "https://github.com/example/demo" },
    });
    expect(imported.statusCode).toBe(201);

    expect(
      (await app.inject({ method: "GET", url: "/api/workspaces/skills" }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/workspaces/skills",
          payload: { skillId: skill.id },
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/api/workspaces/skills/${skill.id}`,
          payload: { enabled: false },
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/workspaces/skills/${skill.id}`,
        })
      ).statusCode,
    ).toBe(204);
  });

  it("returns validation and authentication errors", async () => {
    const { app } = setup();
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/skills",
          payload: { name: "" },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/workspaces/skills",
          payload: {},
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/api/workspaces/skills/${skill.id}`,
          payload: { enabled: "yes" },
        })
      ).statusCode,
    ).toBe(400);

    const unauthorized = Fastify();
    apps.push(unauthorized);
    registerSkillRoutes(unauthorized, {
      auth: { authenticate: vi.fn(async () => null) } as never,
      createUserClient: () => createClient() as never,
      viewerService: {} as never,
    });
    expect(
      (await unauthorized.inject({ method: "GET", url: "/api/skills" }))
        .statusCode,
    ).toBe(401);
  });
});

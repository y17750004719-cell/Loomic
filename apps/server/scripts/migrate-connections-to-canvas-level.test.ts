import { describe, expect, it, vi } from "vitest";

import {
  migrateCanvasContent,
  migrateConnections,
} from "./migrate-connections-to-canvas-level.js";

describe("canvas connection migration", () => {
  it("moves legacy element connections to the top level and cleans elements", () => {
    const edge = {
      id: "edge",
      fromElementId: "source",
      toElementId: "target",
      dataType: "image",
    };
    const migrated = migrateCanvasContent({
      elements: [
        {
          id: "source",
          type: "image",
          customData: { connections: [edge], title: "Source" },
        },
        {
          id: "target",
          type: "rectangle",
          customData: { type: "image-generator" },
        },
      ],
      appState: {},
      files: {},
    });

    expect(migrated?.connections).toEqual([edge]);
    expect(migrated?.elements).toEqual([
      { id: "source", type: "image", customData: { title: "Source" } },
      {
        id: "target",
        type: "rectangle",
        customData: { type: "image-generator" },
      },
    ]);
  });

  it("does not rewrite fully migrated canvases", () => {
    expect(
      migrateCanvasContent({
        elements: [],
        connections: [],
        appState: {},
        files: {},
      }),
    ).toBeNull();
  });

  it("cleans legacy fields from partially migrated canvases", () => {
    const connection = {
      id: "edge",
      fromElementId: "source",
      toElementId: "target",
      dataType: "image",
    };
    const migrated = migrateCanvasContent({
      elements: [
        {
          id: "source",
          type: "image",
          customData: { connections: [connection] },
        },
        { id: "target", type: "image" },
      ],
      connections: [connection],
    });

    expect(migrated?.connections).toEqual([connection]);
    expect(migrated?.elements).toEqual([
      { id: "source", type: "image" },
      { id: "target", type: "image" },
    ]);
  });
});

function migrationClient(
  rows: Array<{ id: string; version: number; content: unknown }>,
  conflicts: string[] = [],
  failId?: string,
) {
  const writes = vi.fn();
  const ranges: number[] = [];
  const client = {
    from: () => {
      let start = 0;
      let end = 199;
      let id: string | undefined;
      let version: number | undefined;
      let update: { content: unknown; version: number };
      const query = {
        select: () => query,
        not: () => query,
        order: () => query,
        range: (from: number, to: number) => {
          start = from;
          end = to;
          ranges.push(from);
          return query;
        },
        eq: (key: string, value: string | number) => {
          if (key === "id") id = value as string;
          else version = value as number;
          return query;
        },
        update: (value: typeof update) => {
          update = value;
          writes(value);
          return query;
        },
        maybeSingle: async () => {
          const row = rows.find((row) => row.id === id);
          if (id === failId)
            return { data: null, error: new Error("write unavailable") };
          if (!row || conflicts.includes(row.id) || row.version !== version)
            return { data: null, error: null };
          Object.assign(row, update);
          return { data: { id }, error: null };
        },
        // biome-ignore lint/suspicious/noThenProperty: Supabase queries are PromiseLike.
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({
            data: rows
              .filter((row) => !id || row.id === id)
              .slice(start, end + 1)
              .map((row) => structuredClone(row)),
            error: null,
          }).then(resolve),
      };
      return query;
    },
  };
  return { client: client as never, writes, ranges };
}

describe("migration execution", () => {
  it("preserves metadata, explicit deleted connections, and idempotence", () => {
    const source = {
      elements: [
        {
          id: "source",
          type: "image",
          customData: {
            title: "keep",
            connections: [
              {
                id: "old",
                fromElementId: "source",
                toElementId: "target",
                dataType: "image",
              },
            ],
          },
        },
        { id: "target", type: "image" },
      ],
      connections: [],
      files: { file: { dataURL: "oss://bucket/file" } },
      appState: { zoom: 2 },
      extra: "keep",
    };
    const original = structuredClone(source);
    const migrated = migrateCanvasContent(source);
    expect(source).toEqual(original);
    expect(migrated).toMatchObject({
      connections: [],
      files: source.files,
      appState: source.appState,
      extra: "keep",
    });
    expect(
      (migrated?.elements as Array<Record<string, unknown>>)[0]?.customData,
    ).toEqual({ title: "keep" });
    expect(migrateCanvasContent(migrated)).toBeNull();
    for (const invalid of [
      null,
      [],
      { elements: [null] },
      { elements: "bad" },
      { connections: {} },
      { elements: [], connections: [{ id: "bad" }] },
    ]) {
      expect(() => migrateCanvasContent(invalid)).toThrow();
    }
  });

  it("pages all rows and dry run never writes", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const rows = Array.from({ length: 201 }, (_, i) => ({
      id: `canvas-${i}`,
      version: 7,
      content: {
        elements: [],
        files: { file: { dataURL: "oss://bucket/file" } },
      },
    }));
    const { client, writes, ranges } = migrationClient(rows);
    expect(await migrateConnections(client, { dryRun: true })).toEqual({
      migrated: 201,
      skipped: 0,
      failed: 0,
    });
    expect(ranges).toEqual([0, 200]);
    expect(writes).not.toHaveBeenCalled();
    expect(rows.every((row) => row.version === 7)).toBe(true);
    expect(await migrateConnections(client)).toEqual({
      migrated: 201,
      skipped: 0,
      failed: 0,
    });
    expect(rows.every((row) => row.version === 8)).toBe(true);
    expect(await migrateConnections(client)).toEqual({
      migrated: 0,
      skipped: 201,
      failed: 0,
    });
    expect(writes).toHaveBeenCalledTimes(201);
    vi.restoreAllMocks();
  });

  it("continues past malformed rows, conflicts, and write failures", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const rows = [
      { id: "invalid", version: 3, content: { elements: [null] } },
      { id: "conflict", version: 3, content: {} },
      { id: "failed", version: 3, content: {} },
      { id: "good", version: 3, content: {} },
    ];
    const original = structuredClone(rows);
    const { client } = migrationClient(rows, ["conflict"], "failed");
    expect(await migrateConnections(client)).toEqual({
      migrated: 1,
      skipped: 0,
      failed: 3,
    });
    expect(rows.slice(0, 3)).toEqual(original.slice(0, 3));
    expect(rows[3]?.version).toBe(4);
    vi.restoreAllMocks();
  });

  it("reconstructs legacy edges for rollback while preserving concurrent canvas data", async () => {
    const edge = {
      id: "edge",
      fromElementId: "source",
      toElementId: "target",
      dataType: "image",
    };
    const content = {
      elements: [
        { id: "source", type: "image", customData: { title: "keep" } },
        { id: "target", type: "image" },
      ],
      connections: [edge],
      files: { image: { dataURL: "oss://bucket/image" } },
      appState: { zoom: 2 },
    };
    const result = migrateCanvasContent(content, true);
    expect(result).toEqual({
      elements: [
        {
          id: "source",
          type: "image",
          customData: { title: "keep", connections: [edge] },
        },
        { id: "target", type: "image" },
      ],
      files: content.files,
      appState: content.appState,
    });
    expect(content.connections).toEqual([edge]);
    expect(migrateCanvasContent(result, true)).toBeNull();
  });
});

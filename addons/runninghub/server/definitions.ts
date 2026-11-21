import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { connection } from "../addon.js";
import {
  type Definition,
  fieldSchema,
  isMedia,
  workflowId,
} from "../workflow.js";
import type { runningHubClient } from "./client.js";

type Store = {
  getConnections(): { connectionId: string }[];
  getActiveConnections(): { connectionId: string }[];
  isAddonEnabled(id: string): boolean;
};
export type DefinitionRouteOptions = {
  workspaceId: string;
  store: Store;
};
type RunningHubClient = ReturnType<typeof runningHubClient>;

const conflict = (message: string) =>
  Object.assign(new Error(message), { statusCode: 409 });
const save = z.object({
  workflowId: z.string(),
  name: z.string().trim().min(1).max(160),
  signature: z.string().length(64),
  revision: z.number().int().nonnegative(),
  fields: z.array(fieldSchema).max(128),
});

export function registerDefinitionRoutes(
  api: FastifyInstance,
  options: DefinitionRouteOptions,
  db: () => Database.Database,
  client: () => RunningHubClient,
) {
  const readDefinition = ({
    data,
    archived,
  }: { data: string; archived: number }): Definition => ({
    ...JSON.parse(data),
    connectionId: connection.connectionId,
    archived: !!archived,
    ...(archived > 1 ? { archivedAt: new Date(archived).toISOString() } : {}),
  });
  const list = (): Definition[] =>
    db()
      .prepare(
        "SELECT r.data,d.archived FROM rh_definitions d JOIN rh_revisions r ON r.id=d.id AND r.revision=d.revision WHERE d.workspace=? ORDER BY d.rowid",
      )
      .all(options.workspaceId)
      .map((row: unknown) =>
        readDefinition(row as { data: string; archived: number }),
      );

  api.get("/definitions", async () => ({
    definitions: list(),
    configured: options.store
      .getActiveConnections()
      .some((item) => item.connectionId === connection.connectionId),
    enabled: options.store.isAddonEnabled("runninghub"),
  }));
  api.get("/definitions/:id/:revision", async (req) => {
    const { id, revision } = z
      .object({
        id: z.string().uuid(),
        revision: z.coerce.number().int().positive(),
      })
      .parse(req.params);
    const row = db()
      .prepare(
        "SELECT r.data,d.archived FROM rh_revisions r JOIN rh_definitions d ON d.id=r.id WHERE d.workspace=? AND r.id=? AND r.revision=?",
      )
      .get(options.workspaceId, id, revision) as
      | { data: string; archived: number }
      | undefined;
    if (!row)
      throw Object.assign(new Error("找不到工作流版本。"), {
        statusCode: 404,
      });
    return readDefinition(row);
  });
  api.post("/test", async () => {
    await client().test();
    return { ok: true };
  });
  api.post("/preview", async (req) =>
    client().inspect(
      workflowId(z.object({ source: z.string() }).parse(req.body).source),
    ),
  );
  api.post("/definitions", async (req) => {
    const body = save.parse(req.body);
    const graph = await client().inspect(workflowId(body.workflowId));
    if (graph.signature !== body.signature)
      throw conflict("远端工作流已更新，请重新预览。");
    if (
      new Set(body.fields.map((field) => field.slotId)).size !==
      body.fields.length
    )
      throw new Error("字段重复。");
    for (const field of body.fields) {
      const original = graph.fields.find(
        (item) => item.slotId === field.slotId,
      );
      const validDefault =
        field.kind === "number"
          ? typeof field.defaultValue === "number"
          : field.kind === "boolean"
            ? typeof field.defaultValue === "boolean"
            : typeof field.defaultValue === "string";
      if (
        !original ||
        original.classType !== field.classType ||
        original.nodeId !== field.nodeId ||
        original.fieldName !== field.fieldName ||
        (!(isMedia(field) && ["image", "text"].includes(original.kind)) &&
          field.kind !== original.kind)
      )
        throw new Error("远端字段或字段类型不匹配。");
      if (field.defaultValue !== undefined && (isMedia(field) || !validDefault))
        throw new Error("默认值类型不符。");
    }
    return db()
      .transaction(() => {
        const existing = list().find(
          (item) => item.workflowId === graph.workflowId,
        );
        if ((existing?.revision ?? 0) !== body.revision)
          throw conflict("定义已更新，请重新读取。");
        if (
          existing &&
          !existing.archived &&
          existing.name === body.name &&
          existing.signature === body.signature &&
          JSON.stringify(existing.fields) === JSON.stringify(body.fields)
        )
          return existing;
        const definition: Definition = {
          ...body,
          workflowId: graph.workflowId,
          id: existing?.id ?? randomUUID(),
          connectionId: connection.connectionId,
          archived: false,
          revision: body.revision + 1,
        };
        db()
          .prepare(
            "INSERT INTO rh_definitions(id,workspace,workflow_id,revision,archived) VALUES (?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,archived=0",
          )
          .run(
            definition.id,
            options.workspaceId,
            definition.workflowId,
            definition.revision,
          );
        db()
          .prepare("INSERT INTO rh_revisions(id,revision,data) VALUES (?,?,?)")
          .run(definition.id, definition.revision, JSON.stringify(definition));
        return definition;
      })
      .immediate();
  });
  api.post("/archive", async (req) => {
    const { id, revision } = z
      .object({ id: z.string().uuid(), revision: z.number().int() })
      .parse(req.body);
    if (
      !db()
        .prepare(
          "UPDATE rh_definitions SET archived=? WHERE workspace=? AND id=? AND revision=? AND archived=0",
        )
        .run(Date.now(), options.workspaceId, id, revision).changes
    )
      throw conflict("定义已更改。");
    return { ok: true };
  });
}

import { isDeepStrictEqual } from "node:util";
import { runningHubClient } from "@loomic/addon-runninghub/client";
import type { AddonConnection } from "@loomic/addon-sdk";
import type Database from "better-sqlite3";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { connection, workflowNodeDescriptor } from "../addon.js";
import {
  type Definition,
  isMedia,
  scalar,
  validateValues,
} from "../workflow.js";
import {
  type DefinitionRouteOptions,
  registerDefinitionRoutes,
} from "./definitions.js";
import { ensureRunningHubSchema } from "./schema.js";

type RunningHubUser = {
  accessToken: string;
  email: string;
  id: string;
  userMetadata: Record<string, unknown>;
};
type AdminClient = {
  database: {
    sqlite: Database.Database;
    withWriteLock<T>(operation: () => T | Promise<T>): Promise<T>;
  };
};
type RunningHubProviderStore = {
  getConnections(): (AddonConnection & {
    apiKey?: string;
    enabled: boolean;
  })[];
  getActiveConnections(): (AddonConnection & {
    apiKey?: string;
    enabled: boolean;
  })[];
  isAddonEnabled(id: string): boolean;
};
type RunningHubRequestAuthenticator = {
  authenticate(
    request: Pick<FastifyRequest, "headers">,
  ): Promise<RunningHubUser | null>;
};
type RunningHubJobService = {
  getJob(
    user: RunningHubUser,
    jobId: string,
  ): Promise<{
    project_id: string | null;
    payload: Record<string, unknown>;
  }>;
  createJob(
    user: RunningHubUser,
    input: {
      workspaceId: string;
      jobType: "workflow_run";
      projectId: string;
      canvasId: string;
      idempotencyKey: string;
      strictIdempotency?: boolean;
      payload: Record<string, unknown>;
    },
  ): Promise<unknown>;
};
const conflict = (message: string) =>
  Object.assign(new Error(message), { statusCode: 409 });
const run = z.object({
  definitionId: z.string().uuid(),
  revision: z.number().int().positive(),
  node_id: z.string().min(1).max(200),
  project_id: z.string().uuid(),
  canvas_id: z.string().uuid(),
  inputs: z.record(z.string(), scalar),
  idempotency_key: z.string().uuid(),
});
export type RunningHubRouteOptions = Omit<DefinitionRouteOptions, "store"> & {
  auth: RunningHubRequestAuthenticator;
  store: RunningHubProviderStore;
  getAdminClient: () => AdminClient;
  jobService: RunningHubJobService;
};

type WorkflowContent = {
  nodes: {
    id: string;
    type: string;
    data: Record<string, unknown>;
  }[];
  edges: {
    source: string;
    target: string;
    targetHandle?: string | null;
  }[];
};

function connectedWorkflowImages(content: WorkflowContent, nodeId: string) {
  const bound: Record<string, string> = {};
  for (const edge of content.edges.filter((item) => item.target === nodeId)) {
    const source = content.nodes.find((item) => item.id === edge.source);
    const outputs = Array.isArray(source?.data.outputs)
      ? (source.data.outputs as Record<string, unknown>[])
      : [];
    const output = outputs.find(
      (item) => item.id === source?.data.currentOutputId,
    );
    const asset =
      source?.type === "image-input"
        ? source.data.assetId
        : typeof output?.mimeType === "string" &&
            output.mimeType.startsWith("image/")
          ? output.assetId
          : undefined;
    if (!edge.targetHandle || typeof asset !== "string" || !asset)
      throw new Error("上游节点需要选择一张图片。");
    bound[edge.targetHandle] = asset;
  }
  return bound;
}

export function registerRunningHub(
  app: FastifyInstance,
  options: RunningHubRouteOptions,
) {
  ensureRunningHubSchema(options.getAdminClient().database.sqlite);
  app.register(
    async (api) => {
      api.addHook("onRequest", async (req, reply) => {
        if (!(await options.auth.authenticate(req)))
          return reply.code(401).send({ message: "请先登录。" });
      });
      api.setErrorHandler(
        (err: Error & { statusCode?: number }, _req, reply) => {
          const status =
            err instanceof z.ZodError ? 400 : (err.statusCode ?? 400);
          reply.code(status).send({
            message:
              err instanceof z.ZodError
                ? "字段或远端响应格式无效。"
                : err.message,
          });
        },
      );
      const db = () => options.getAdminClient().database.sqlite;
      function client() {
        const stored = options.store
          .getConnections()
          .find((item) => item.connectionId === connection.connectionId);
        if (
          !stored?.apiKey ||
          !stored.enabled ||
          !options.store.isAddonEnabled("runninghub")
        )
          throw conflict("请启用 RunningHub 并保存 API Key。");
        return runningHubClient(stored.apiKey);
      }
      registerDefinitionRoutes(api, options, db, client);
      api.post("/run", async (req) => {
        const user = await options.auth.authenticate(req);
        if (!user) throw new Error("请先登录。");
        const body = run.parse(req.body);
        const previous = db()
          .prepare(
            "SELECT id FROM background_jobs WHERE workspace_id=? AND canvas_id=? AND job_type='workflow_run' AND json_extract(data,'$.created_by')=? AND json_extract(data,'$.idempotency_key')=?",
          )
          .get(
            options.workspaceId,
            body.canvas_id,
            user.id,
            body.idempotency_key,
          ) as { id: string } | undefined;
        if (previous) {
          const job = await options.jobService.getJob(user, previous.id);
          const saved = job.payload.definition as Definition;
          if (
            job.project_id !== body.project_id ||
            job.payload.node_id !== body.node_id ||
            saved.id !== body.definitionId ||
            saved.revision !== body.revision ||
            !isDeepStrictEqual(job.payload.inputs, body.inputs)
          )
            throw conflict("本次提交与已保存的任务参数不同。");
          return { job };
        }
        client();
        const row = db()
          .prepare(
            "SELECT r.data FROM rh_definitions d JOIN rh_revisions r ON d.id=r.id WHERE d.workspace=? AND d.id=? AND r.revision=? AND d.archived=0",
          )
          .get(options.workspaceId, body.definitionId, body.revision) as
          | { data: string }
          | undefined;
        if (!row) throw conflict("RunningHub 定义版本不可用或已归档。");
        const definition = JSON.parse(row.data) as Definition;
        validateValues(definition.fields, body.inputs);
        const canvas = db()
          .prepare(
            "SELECT data FROM canvases WHERE id=? AND project_id=? AND deleted_at IS NULL",
          )
          .get(body.canvas_id, body.project_id) as { data: string } | undefined;
        const content = canvas
          ? (JSON.parse(canvas.data).content as WorkflowContent | undefined)
          : undefined;
        const node = content?.nodes.find((item) => item.id === body.node_id);
        if (
          !content ||
          !node ||
          node.type !== workflowNodeDescriptor.type ||
          node.data.definitionId !== definition.id ||
          node.data.revision !== definition.revision
        )
          throw conflict("请保存当前画布和 RunningHub 定义版本后重试。");
        const connected = connectedWorkflowImages(content, body.node_id);
        for (const [slot, asset] of Object.entries(connected)) {
          if (
            !definition.fields.some(
              (field) => field.slotId === slot && isMedia(field),
            ) ||
            body.inputs[slot] !== asset
          )
            throw conflict("上游图片或端口已改变，请重新运行。");
        }
        for (const field of definition.fields.filter(
          (item) => item.kind === "image" || item.kind === "image-url",
        )) {
          const asset = body.inputs[field.slotId];
          if (
            asset &&
            !db()
              .prepare(
                "SELECT 1 FROM asset_objects WHERE id=? AND workspace_id=? AND deleted_at IS NULL AND json_extract(data,'$.mime_type') LIKE 'image/%'",
              )
              .get(asset, options.workspaceId)
          )
            throw new Error("输入素材不可用。");
        }
        return {
          job: await options.jobService.createJob(user, {
            workspaceId: options.workspaceId,
            jobType: "workflow_run",
            strictIdempotency: true,
            projectId: body.project_id,
            canvasId: body.canvas_id,
            idempotencyKey: body.idempotency_key,
            payload: {
              node_id: body.node_id,
              definition,
              inputs: body.inputs,
            },
          }),
        };
      });
    },
    { prefix: "/api/runninghub" },
  );
}

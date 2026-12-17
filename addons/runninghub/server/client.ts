import { createHash } from "node:crypto";
import { z } from "zod";
import { connection } from "../addon.js";
import {
  type Field,
  type GraphSummary,
  type Preview,
  type RemoteSource,
  type Values,
  isMedia,
  validateValues,
} from "../workflow.js";
import { fieldSlotId, inspectApp } from "./app-parameters.js";

const nodeSchema = z.object({
  class_type: z.string(),
  inputs: z.record(z.string(), z.unknown()),
  _meta: z.object({ title: z.string().optional() }).optional(),
});
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sorted(v)]),
    );
  return value;
}
function summarizeGraph(
  graph: Record<string, z.infer<typeof nodeSchema>>,
): GraphSummary {
  const entries = Object.entries(graph);
  const tooLarge: GraphSummary = {
    nodes: [],
    edges: [],
    graphUnavailable: "too-large",
  };
  if (entries.length > 400) return tooLarge;
  const edges: GraphSummary["edges"] = [];
  for (const [target, node] of entries) {
    const sources = new Set<string>();
    for (const input of Object.values(node.inputs)) {
      if (!Array.isArray(input) || input.length !== 2) continue;
      const [source, slot] = input as unknown[];
      if (
        typeof source !== "string" ||
        !Object.hasOwn(graph, source) ||
        typeof slot !== "number" ||
        !Number.isInteger(slot) ||
        slot < 0
      )
        continue;
      if (sources.has(source)) continue;
      sources.add(source);
      edges.push({ source, target });
      if (edges.length > 800) return tooLarge;
    }
  }
  return {
    nodes: entries.map(([id, node]) => ({
      id,
      title: (node._meta?.title?.trim() || node.class_type).slice(0, 160),
      classType: node.class_type.slice(0, 160),
    })),
    edges,
  };
}
export function inspectGraph(workflowId: string, prompt: string): Preview {
  const graph = z.record(z.string(), nodeSchema).parse(JSON.parse(prompt));
  const fields: Field[] = [];
  if (!Object.keys(graph).length) throw new Error("远端工作流为空。");
  for (const [nodeId, node] of Object.entries(graph))
    for (const [fieldName, v] of Object.entries(node.inputs)) {
      if (
        typeof v !== "number" &&
        typeof v !== "string" &&
        typeof v !== "boolean"
      )
        continue;
      const kind =
        ["LoadImage", "LoadImageMask"].includes(node.class_type) &&
        fieldName === "image"
          ? "image"
          : typeof v === "number"
            ? "number"
            : typeof v === "boolean"
              ? "boolean"
              : "text";
      const slotId = fieldSlotId(nodeId, fieldName);
      fields.push({
        slotId,
        nodeId,
        fieldName,
        classType: node.class_type,
        label: `${node._meta?.title || node.class_type} · ${fieldName}`.slice(
          0,
          160,
        ),
        kind,
        required: kind === "image",
        ...(kind === "image" ? {} : { defaultValue: v }),
      });
    }
  const execution = Object.fromEntries(
    Object.entries(graph).map(([id, { class_type, inputs }]) => [
      id,
      { class_type, inputs },
    ]),
  );
  return {
    workflowId,
    fields,
    ...summarizeGraph(graph),
    signature: createHash("sha256")
      .update(JSON.stringify(sorted(execution)))
      .digest("hex"),
  };
}
const envelope = z.object({ code: z.number(), data: z.unknown() });
const querySchema = z.object({
  status: z.string(),
  results: z
    .array(z.object({ url: z.string().url(), outputType: z.string() }))
    .nullish(),
  errorCode: z.union([z.string(), z.number()]).nullish(),
});
export function runningHubClient(
  key: string,
  transport: typeof fetch = fetch,
  timeoutMs = 60_000,
  signal?: AbortSignal,
) {
  async function request(
    path: string,
    body?: FormData | Record<string, unknown>,
  ) {
    signal?.throwIfAborted();
    const form = body instanceof FormData;
    const timeout = AbortSignal.timeout(timeoutMs);
    let response: Response;
    try {
      response = await transport(connection.baseUrl + path, {
        method: body ? "POST" : "GET",
        redirect: "error",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        headers: {
          Authorization: `Bearer ${key}`,
          ...(body && !form ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: form ? body : JSON.stringify(body) } : {}),
      });
    } catch (cause) {
      signal?.throwIfAborted();
      throw new TypeError("无法连接 RunningHub，请稍后重试。", { cause });
    }
    if (!response.ok)
      throw Object.assign(new Error(`RunningHub HTTP ${response.status}`), {
        status: response.status,
        retryAfter: response.headers.get("Retry-After"),
      });
    return response.json().catch(() => {
      throw new Error("RunningHub 返回的响应格式无效。");
    }) as Promise<unknown>;
  }
  async function api(path: string, body?: FormData | Record<string, unknown>) {
    const parsed = envelope.safeParse(await request(path, body));
    if (!parsed.success) throw new Error("RunningHub 返回的响应格式无效。");
    const result = parsed.data;
    if (result.code !== 0)
      throw Object.assign(new Error(`RunningHub 拒绝请求 (${result.code})`), {
        rejected: true,
      });
    return result.data;
  }
  return {
    async test() {
      await api("/uc/openapi/accountStatus", { apikey: key });
    },
    async inspect(id: string) {
      const data = z.object({ prompt: z.string() }).parse(
        await api("/api/openapi/getJsonApiFormat", {
          apiKey: key,
          workflowId: id,
        }),
      );
      return inspectGraph(id, data.prompt);
    },
    async inspectApp(id: string) {
      const query = new URLSearchParams({ apiKey: key, webappId: id });
      const preview = inspectApp(
        id,
        await api(`/api/webapp/apiCallDemo?${query}`),
      );
      if (key && JSON.stringify(preview).includes(key))
        throw new Error("RunningHub 返回的 AI 应用参数格式无效。");
      return preview;
    },
    async upload(blob: Blob, name: string) {
      const form = new FormData();
      form.append("file", blob, name);
      return z
        .object({ fileName: z.string().min(1), download_url: z.string().url() })
        .parse(await api("/openapi/v2/media/upload/binary", form));
    },
    async create(
      workflowId: string,
      nodeInfoList: {
        nodeId: string;
        fieldName: string;
        fieldValue: unknown;
      }[],
    ) {
      return z
        .object({
          taskId: z.string().min(1),
          taskStatus: z.string().optional(),
        })
        .parse(
          await api("/task/openapi/create", {
            apiKey: key,
            workflowId,
            nodeInfoList,
          }),
        );
    },
    async createApp(
      webappId: string,
      nodeInfoList: {
        nodeId: string;
        fieldName: string;
        fieldValue: string | number | boolean;
      }[],
    ) {
      return z
        .object({
          taskId: z.string().regex(/^\d{1,30}$/),
          taskStatus: z.string().optional(),
        })
        .parse(
          await api("/task/openapi/ai-app/run", {
            apiKey: key,
            webappId,
            nodeInfoList: nodeInfoList.map((field) => ({
              ...field,
              fieldValue: String(field.fieldValue),
            })),
          }),
        );
    },
    async query(taskId: string) {
      return querySchema.parse(await request("/openapi/v2/query", { taskId }));
    },
    async cancel(taskId: string) {
      await api("/task/openapi/cancel", { apiKey: key, taskId });
    },
  };
}
export function inspectSource(
  client: ReturnType<typeof runningHubClient>,
  source: RemoteSource,
) {
  return source.sourceType === "app"
    ? client.inspectApp(source.webappId)
    : client.inspect(source.workflowId);
}

export async function overrides(
  fields: Field[],
  values: Values,
  upload: (
    id: string,
    slot: string,
  ) => Promise<{ fileName: string; download_url: string }>,
  preparedSlots?: ReadonlySet<string>,
) {
  validateValues(fields, values, preparedSlots);
  const uploads = new Map<string, Awaited<ReturnType<typeof upload>>>();
  const result = [];
  for (const f of fields) {
    let value = values[f.slotId] ?? f.defaultValue;
    const prepared = preparedSlots?.has(f.slotId);
    if (value === undefined && !prepared) continue;
    if (isMedia(f)) {
      if (!value && !prepared) continue;
      const id = String(value ?? "");
      const key = prepared ? `${f.slotId}:${id}` : id;
      const file = uploads.get(key) ?? (await upload(id, f.slotId));
      uploads.set(key, file);
      value = f.kind === "image" ? file.fileName : file.download_url;
    }
    if (value === undefined) continue;
    result.push({
      nodeId: f.nodeId,
      fieldName: f.fieldName,
      fieldValue: value,
    });
  }
  return result;
}

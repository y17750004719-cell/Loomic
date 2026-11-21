import { z } from "zod";
export const scalar = z.union([
  z.string().max(100000),
  z.number().finite(),
  z.boolean(),
]);
export const fieldSchema = z.object({
  slotId: z.string().min(1).max(256),
  nodeId: z.string().min(1),
  fieldName: z.string().min(1),
  classType: z.string().min(1),
  label: z.string().trim().min(1).max(160),
  kind: z.enum(["text", "number", "boolean", "image", "image-url"]),
  required: z.boolean(),
  defaultValue: scalar.optional(),
});
export type Field = z.infer<typeof fieldSchema>;
export type Values = Record<string, string | number | boolean>;
export type Definition = {
  id: string;
  connectionId: "runninghub";
  archivedAt?: string;
  workflowId: string;
  revision: number;
  name: string;
  fields: Field[];
  signature: string;
  archived: boolean;
};
export type GraphSummary = {
  nodes: { id: string; title: string; classType: string }[];
  edges: { source: string; target: string }[];
  graphUnavailable?: "too-large";
};
export type Preview = GraphSummary & {
  workflowId: string;
  fields: Field[];
  signature: string;
};
export function workflowId(input: string) {
  const value = input.trim();
  if (/^\d{1,30}$/.test(value)) return value;
  const url = URL.canParse(value) ? new URL(value) : undefined;
  const official =
    url &&
    !url.username &&
    !url.password &&
    ["https://www.runninghub.cn", "https://www.runninghub.ai"].includes(
      url.origin,
    );
  const path = official ? url.pathname : value;
  if (/^\/(?:run\/ai-app|ai-detail)(?:\/|$)/.test(path))
    throw new Error(
      "这是 AI 应用链接，目前只支持原生工作流，请改用工作流链接。",
    );
  const match = official
    ? path.match(/^\/(?:run\/)?workflow\/(\d{1,30})\/?$/)
    : path.match(/^\/run\/workflow\/(\d{1,30})\/?$/);
  if (!match?.[1])
    throw new Error("请输入原生工作流 ID 或 RunningHub 的 /workflow/ 链接。");
  return match[1];
}
export function validateValues(fields: Field[], values: Values) {
  for (const key of Object.keys(values))
    if (!fields.some((f) => f.slotId === key))
      throw new Error("工作流包含未知输入。");
  for (const f of fields) {
    const value = values[f.slotId] ?? f.defaultValue;
    if (value === undefined || value === "") {
      if (f.required) throw new Error(`请填写${f.label}。`);
      if (value === undefined) continue;
    }
    const matchesType =
      f.kind === "number"
        ? typeof value === "number"
        : f.kind === "boolean"
          ? typeof value === "boolean"
          : typeof value === "string";
    if (!matchesType) throw new Error(`${f.label}的类型不匹配。`);
    if (
      isMedia(f) &&
      value !== "" &&
      !z.string().uuid().safeParse(value).success
    )
      throw new Error(`${f.label}需要 Loomic 图片素材。`);
  }
}
export function isMedia(f: Pick<Field, "kind">) {
  return f.kind === "image" || f.kind === "image-url";
}

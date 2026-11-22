import { providerCapabilities } from "./server/capabilities.js";
import { fieldSchema, isMedia } from "./workflow.js";

export const connection = {
  providerId: "runninghub",
  connectionId: "runninghub",
  protocol: "runninghub",
  capabilities: ["workflow"],
  baseUrl: "https://www.runninghub.cn",
} as const;
export const manifest = {
  id: "runninghub",
  displayName: "RunningHub",
  apiVersion: 1,
  version: "0.1.0",
  extensions: ["provider", "node"],
} as const;
export const workflowNodeDescriptor = {
  type: "runninghub-workflow",
  jobType: "workflow_run",
  produces: "both",
  getPorts(node: { data?: Record<string, unknown> }) {
    const fields = fieldSchema.array().safeParse(node.data?.workflowFields);
    if (!fields.success) return [];
    return fields.data.filter(isMedia).map((field) => ({
      input: field.slotId,
      kind: "image" as const,
      required: field.required,
    }));
  },
  maxInputs: 128,
  runtimeFields: [
    "outputs",
    "currentOutputId",
    "status",
    "jobId",
    "runKey",
    "resultNotice",
    "error",
  ],
  pendingField: "runKey",
  idempotencyField: "runKey",
} as const;
export const imageActionDescriptor = {
  sourceType: manifest.id,
  jobType: workflowNodeDescriptor.jobType,
  idempotencyField: workflowNodeDescriptor.idempotencyField,
} as const;
export const plugin = {
  imageAction: imageActionDescriptor,
  manifest,
  settingsRequires: "addon-request" as const,
  nodes: [workflowNodeDescriptor],
  protocols: [
    {
      protocol: connection.protocol,
      ...providerCapabilities,
      capabilities: connection.capabilities,
    },
  ],
  connections: [connection],
  builtin: {
    ...connection,
    key: "builtin:runninghub",
    displayName: "RunningHub",
    description: "ComfyUI 工作流",
  },
  ownsConnection(c: { providerId: string; connectionId: string }) {
    return (
      c.providerId === connection.providerId &&
      c.connectionId === connection.connectionId
    );
  },
};

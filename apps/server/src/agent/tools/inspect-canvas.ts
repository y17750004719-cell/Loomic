import type { ToolRuntime } from "@langchain/core/tools";
import { workflowCanvasContentSchema } from "@loomic/shared";
import { tool } from "langchain";
import { z } from "zod";
import type { LocalClient } from "../../database/user.js";

import { getAgentConfigurable } from "../agent-config.js";

type CanvasElementSummary = {
  id?: string;
  type?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
  isDeleted?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function runInspectCanvas(client: LocalClient, canvasId: string) {
  const { data, error } = await client
    .from("canvases")
    .select("name, content, version, canvas_type")
    .eq("id", canvasId)
    .maybeSingle();

  if (error || !data) {
    return { error: "Canvas is unavailable for this user." };
  }

  if (data.canvas_type === "workflow") {
    const parsed = workflowCanvasContentSchema.safeParse(data.content);
    if (!parsed.success)
      return { error: "Workflow canvas content is invalid." };
    return {
      canvasType: "workflow",
      name: data.name,
      version: data.version,
      nodeCount: parsed.data.nodes.length,
      nodes: parsed.data.nodes.map((node) => ({
        id: node.id,
        type: node.type,
        position: node.position,
        width: node.width,
        height: node.height,
        label: node.data.label,
        prompt: node.data.prompt,
        model: node.data.model,
        status: node.data.status,
        assetId: node.data.assetId,
        currentOutputId: node.data.currentOutputId,
        outputs: node.data.outputs?.map(({ id, assetId, mimeType }) => ({
          id,
          assetId,
          mimeType,
        })),
      })),
      edges: parsed.data.edges,
    };
  }
  const content = isRecord(data.content) ? data.content : {};
  const elements = Array.isArray(content.elements) ? content.elements : [];
  const summaries: CanvasElementSummary[] = elements.flatMap((element) => {
    if (!isRecord(element)) return [];
    const summary: CanvasElementSummary = {};
    for (const key of ["id", "type", "text"] as const) {
      if (typeof element[key] === "string") summary[key] = element[key];
    }
    for (const key of ["x", "y", "width", "height"] as const) {
      if (typeof element[key] === "number") summary[key] = element[key];
    }
    if (typeof element.isDeleted === "boolean") {
      summary.isDeleted = element.isDeleted;
    }
    return [summary];
  });

  return {
    name: data.name,
    version: data.version,
    elementCount: summaries.length,
    elements: summaries,
  };
}

export function createInspectCanvasTool(deps: {
  createUserClient: (accessToken: string) => LocalClient;
}) {
  return tool(
    async (_input: Record<string, never>, runtime: ToolRuntime) => {
      const { access_token, canvas_id } = getAgentConfigurable(runtime);
      if (!access_token || !canvas_id) {
        return { error: "Canvas context is unavailable for this run." };
      }
      return runInspectCanvas(deps.createUserClient(access_token), canvas_id);
    },
    {
      name: "inspect_canvas",
      description:
        "Read the current canvas name, version, and concise summaries of its elements. This tool never changes canvas content.",
      schema: z.object({}),
    },
  );
}

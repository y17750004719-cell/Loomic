import type { WorkflowCanvasContent, WorkflowCanvasNode } from "@loomic/shared";

export type MediaResult = {
  asset_id: string;
  signed_url: string;
  object_path: string;
  width: number;
  height: number;
  mime_type: string;
  duration_seconds?: number;
};

export function createGeneratedWorkflowNode(
  content: WorkflowCanvasContent,
  jobId: string,
  result: MediaResult,
  payload: Record<string, unknown>,
): WorkflowCanvasNode {
  const nodeId = `agent-${jobId}`;
  const video = result.mime_type.startsWith("video/");
  const ratio =
    typeof payload.custom_ratio === "string" && payload.ratio === "custom"
      ? payload.custom_ratio
      : typeof payload.aspect_ratio === "string"
        ? payload.aspect_ratio
        : typeof payload.ratio === "string" && payload.ratio.includes(":")
          ? payload.ratio
          : `${result.width}:${result.height}`;
  const scale = 400 / Math.max(result.width, result.height);
  const rightmost = content.nodes.reduce<WorkflowCanvasNode | undefined>(
    (right, node) =>
      !right ||
      node.position.x + (node.width ?? 400) >
        right.position.x + (right.width ?? 400)
        ? node
        : right,
    undefined,
  );
  const node: WorkflowCanvasNode = {
    id: nodeId,
    type: video ? "video-generator" : "image-generator",
    width: Math.round(result.width * scale),
    height: Math.round(result.height * scale),
    position: rightmost
      ? {
          x: rightmost.position.x + (rightmost.width ?? 400) + 64,
          y: rightmost.position.y,
        }
      : { x: 160, y: 160 },
    data: {
      label: String(payload.title ?? (video ? "视频生成" : "图片生成")),
      origin: "agent",
      prompt: String(payload.prompt ?? ""),
      model: typeof payload.model === "string" ? payload.model : undefined,
      aspectRatio: ratio,
      quality:
        typeof payload.quality === "string" ? payload.quality : undefined,
      resolution:
        typeof payload.resolution === "string" ? payload.resolution : undefined,
      duration:
        typeof payload.duration === "number" ? payload.duration : undefined,
      enableAudio:
        typeof payload.enable_audio === "boolean"
          ? payload.enable_audio
          : undefined,
      outputFormat:
        typeof payload.output_format === "string"
          ? payload.output_format
          : undefined,
      providerOptions:
        payload.provider_options &&
        typeof payload.provider_options === "object" &&
        !Array.isArray(payload.provider_options)
          ? (payload.provider_options as Record<string, unknown>)
          : undefined,
      status: "succeeded",
      currentOutputId: `output-${jobId}`,
      outputs: [
        {
          id: `output-${jobId}`,
          assetId: result.asset_id,
          width: result.width,
          height: result.height,
          mimeType: result.mime_type,
          createdAt: new Date().toISOString(),
          jobId,
          ...(result.duration_seconds !== undefined
            ? { durationSeconds: result.duration_seconds }
            : {}),
        },
      ],
    },
  };
  return node;
}

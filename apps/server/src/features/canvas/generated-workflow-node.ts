import {
  IMAGE_RATIOS,
  type WorkflowCanvasContent,
  type WorkflowCanvasNode,
} from "@loomic/shared";
import type {
  ImageBackground,
  ImageComplexity,
  ImageOutputFormat,
  ImageSvgOptions,
} from "@loomic/shared";

const outputFormats = ["png", "jpg", "webp", "gif", "svg"] as const;
const backgrounds = ["auto", "opaque", "transparent"] as const;
const complexities = ["low", "medium", "high"] as const;
const moderations = ["auto", "low"] as const;
const reasoningEfforts = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;

function isOneOf<T extends string>(
  value: unknown,
  choices: readonly T[],
): value is T {
  return typeof value === "string" && choices.includes(value as T);
}

function imageSvgOptions(value: unknown): ImageSvgOptions | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const input = value as Record<string, unknown>;
  const model = typeof input.model === "string" ? input.model : undefined;
  const reasoning =
    input.reasoning && typeof input.reasoning === "object"
      ? (input.reasoning as Record<string, unknown>)
      : undefined;
  const effort = reasoning?.effort;
  if (!model && !isOneOf(effort, reasoningEfforts)) return undefined;
  return {
    ...(model ? { model } : {}),
    ...(isOneOf(effort, reasoningEfforts) ? { reasoning: { effort } } : {}),
  };
}

export type MediaResult = {
  asset_id: string;
  signed_url: string;
  object_path: string;
  width: number;
  height: number;
  mime_type: string;
  duration_seconds?: number;
  provider_metadata?: Record<string, unknown>;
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
        : typeof payload.aspectRatio === "string"
          ? payload.aspectRatio
          : typeof payload.ratio === "string" && payload.ratio.includes(":")
            ? payload.ratio
            : typeof payload.ratio === "string" && payload.ratio in IMAGE_RATIOS
              ? IMAGE_RATIOS[payload.ratio as keyof typeof IMAGE_RATIOS]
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
  const source =
    typeof payload.eraseSourceNodeId === "string"
      ? content.nodes.find((node) => node.id === payload.eraseSourceNodeId)
      : undefined;
  const position = source
    ? {
        x: source.position.x + (source.width ?? 400) + 32,
        y: source.position.y,
      }
    : undefined;
  if (position)
    for (const node of [...content.nodes].sort(
      (a, b) => a.position.y - b.position.y,
    )) {
      if (
        node.position.x < position.x + result.width * scale &&
        node.position.x + (node.width ?? 400) > position.x &&
        node.position.y < position.y + result.height * scale &&
        node.position.y + (node.height ?? 400) > position.y
      ) {
        position.y = node.position.y + (node.height ?? 400) + 32;
      }
    }
  const node: WorkflowCanvasNode = {
    id: nodeId,
    type: video ? "video-generator" : "image-input",
    width: Math.round(result.width * scale),
    height: Math.round(result.height * scale),
    position:
      position ??
      (rightmost
        ? {
            x: rightmost.position.x + (rightmost.width ?? 400) + 64,
            y: rightmost.position.y,
          }
        : { x: 160, y: 160 }),
    data: {
      label: String(payload.title ?? (video ? "视频生成" : "图片生成")),
      origin: "agent",
      ...(!video ? { assetId: result.asset_id } : {}),
      ...(!video ? { mimeType: result.mime_type } : {}),
      prompt: String(payload.prompt ?? ""),
      model: typeof payload.model === "string" ? payload.model : undefined,
      aspectRatio: ratio,
      quality:
        typeof payload.quality === "string" ? payload.quality : undefined,
      resolution:
        typeof payload.resolution === "string" ? payload.resolution : undefined,
      size: typeof payload.size === "string" ? payload.size : undefined,
      inputFidelity:
        payload.input_fidelity === "high" || payload.input_fidelity === "low"
          ? payload.input_fidelity
          : undefined,
      thinkingLevel:
        payload.thinking_level === "minimal" ||
        payload.thinking_level === "medium" ||
        payload.thinking_level === "high"
          ? payload.thinking_level
          : undefined,
      duration:
        typeof payload.duration === "number" ? payload.duration : undefined,
      enableAudio:
        typeof payload.enable_audio === "boolean"
          ? payload.enable_audio
          : undefined,
      outputFormat: isOneOf(payload.output_format, outputFormats)
        ? payload.output_format
        : undefined,
      n: typeof payload.n === "number" ? payload.n : undefined,
      background: isOneOf(payload.background, backgrounds)
        ? (payload.background as ImageBackground)
        : undefined,
      outputCompression:
        typeof payload.output_compression === "number"
          ? payload.output_compression
          : undefined,
      complexity: isOneOf(payload.complexity, complexities)
        ? (payload.complexity as ImageComplexity)
        : undefined,
      moderation: isOneOf(payload.moderation, moderations)
        ? payload.moderation
        : undefined,
      frameCount:
        typeof payload.frame_count === "number"
          ? payload.frame_count
          : undefined,
      frameDurationMs:
        typeof payload.frame_duration_ms === "number"
          ? payload.frame_duration_ms
          : undefined,
      svg: imageSvgOptions(payload.svg),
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
          ...(typeof payload.model === "string"
            ? { sourceModel: payload.model }
            : {}),
          ...(payload.provider_options &&
          typeof payload.provider_options === "object" &&
          !Array.isArray(payload.provider_options)
            ? {
                providerOptions: payload.provider_options as Record<
                  string,
                  unknown
                >,
              }
            : {}),
          ...(result.provider_metadata
            ? { providerMetadata: result.provider_metadata }
            : {}),
          ...(result.duration_seconds !== undefined
            ? { durationSeconds: result.duration_seconds }
            : {}),
        },
      ],
    },
  };
  return node;
}

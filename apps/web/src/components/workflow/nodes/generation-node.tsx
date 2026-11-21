import { assetDownloadUrl } from "@/lib/local-media-url";
import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import { getVideoDisplayDimensions } from "@/lib/media-display-dimensions";
import type { NodeProps } from "@xyflow/react";
import { Download, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { workflowVideoSrc } from "../hooks/use-workflow-media";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import {
  WorkflowNodeFrame,
  WorkflowNodeResizer,
  WorkflowPort,
} from "./workflow-node-frame";
import { WorkflowPreviewImage } from "./workflow-preview-image";

export function GenerationNode(props: NodeProps<WorkflowNode>) {
  const isVideo = props.type === "video-generator";
  return (
    <GenerationFrame
      node={props}
      isVideo={isVideo}
      ports={
        <>
          <WorkflowPort type="target" id="image" title="输入图片" />
          {!isVideo && (
            <WorkflowPort type="source" id="image" title="输出图片" />
          )}
        </>
      }
    />
  );
}

export function generationFrameSize(
  { data, width, height }: Pick<WorkflowNode, "data" | "width" | "height">,
  isVideo: boolean,
) {
  const defaultSize = isVideo
    ? getVideoDisplayDimensions(data.aspectRatio ?? "16:9")
    : getImageDisplayDimensions(data.aspectRatio ?? "1:1");
  return {
    width: width && width > 0 ? width : defaultSize.width,
    height: height && height > 0 ? height : defaultSize.height,
  };
}

export function GenerationFrame({
  node,
  isVideo = false,
  ports,
}: {
  node: NodeProps<WorkflowNode>;
  isVideo?: boolean;
  ports: ReactNode;
}) {
  const { selectOutput } = useWorkflowCanvas();
  const { id, data, selected } = node;
  const activeOutput = data.outputs?.find(
    (output) => output.id === data.currentOutputId,
  );
  const hasPreview = Boolean(activeOutput);
  const isVideoOutput = activeOutput?.mimeType.startsWith("video/");
  const loading = data.status === "queued" || data.status === "running";
  return (
    <WorkflowNodeFrame
      data-generator-kind={isVideo ? "video" : "image"}
      style={generationFrameSize(node, isVideo)}
    >
      <WorkflowNodeResizer selected={selected} />
      {ports}
      <div className="workflow-generator-preview" data-empty={!hasPreview}>
        {activeOutput && isVideoOutput ? (
          // biome-ignore lint/a11y/useMediaCaption: Generated media has no caption track.
          <video
            src={workflowVideoSrc(activeOutput.assetId, activeOutput.videoUrl)}
            preload={selected ? "metadata" : "none"}
            controls
            playsInline
            className="nowheel h-full w-full object-contain"
            aria-label="生成视频预览"
          />
        ) : activeOutput?.mimeType.startsWith("image/") ? (
          <WorkflowPreviewImage
            key={activeOutput.assetId}
            assetId={activeOutput.assetId}
            fallback={activeOutput.imageUrl}
            alt="生成结果"
            className="h-full w-full object-contain"
          />
        ) : null}
        {loading && (
          <output
            aria-label="生成状态"
            className="absolute inset-0 flex items-center justify-center rounded-[8px] bg-muted"
          >
            <LoaderCircle
              aria-hidden="true"
              size={24}
              className="animate-spin text-muted-foreground"
            />
            <span className="sr-only">
              {data.status === "queued" ? "排队中" : "生成中"}
            </span>
          </output>
        )}
      </div>
      {selected && (
        <div className="nodrag nowheel absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2">
          {data.outputs && data.outputs.length > 1 && (
            <div className="flex gap-1 overflow-x-auto rounded-xl bg-card/95 p-1 shadow-card">
              {data.outputs.map((output, index) => (
                <button
                  key={output.id}
                  type="button"
                  onClick={() => selectOutput(id, output.id)}
                  aria-label={`选择第 ${index + 1} 个生成结果`}
                  aria-pressed={output.id === data.currentOutputId}
                  className={`size-10 shrink-0 overflow-hidden rounded-lg border text-xs ${output.id === data.currentOutputId ? "border-foreground" : "border-border"}`}
                >
                  {output.mimeType.startsWith("image/") ? (
                    <WorkflowPreviewImage
                      assetId={output.assetId}
                      size={256}
                      fallback={output.imageUrl}
                      alt=""
                      className="size-full object-cover"
                    />
                  ) : (
                    index + 1
                  )}
                </button>
              ))}
            </div>
          )}
          {activeOutput && (
            <a
              className="ml-auto inline-flex items-center gap-1 rounded-lg bg-card/95 px-2 py-1.5 text-xs text-muted-foreground shadow-card hover:text-foreground"
              href={assetDownloadUrl(activeOutput.assetId)}
              download={isVideoOutput ? "video.mp4" : "image.png"}
            >
              <Download size={12} />
              下载{isVideoOutput ? "视频" : "图片"}
            </a>
          )}
        </div>
      )}
    </WorkflowNodeFrame>
  );
}

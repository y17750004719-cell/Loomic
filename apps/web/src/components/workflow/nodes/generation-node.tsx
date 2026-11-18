import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import { getVideoDisplayDimensions } from "@/lib/media-display-dimensions";
import {
  Handle,
  type NodeProps,
  NodeResizer,
  Position,
  useReactFlow,
  useStore,
  useViewport,
} from "@xyflow/react";
import { Download, LoaderCircle } from "lucide-react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import { GenerationComposer } from "./generation-composer";

function GenerationComposerOverlay({
  id,
  data,
  isVideo,
  x,
  y,
}: {
  id: string;
  data: WorkflowNode["data"];
  isVideo: boolean;
  x: number;
  y: number;
}) {
  useViewport();
  const { flowToScreenPosition } = useReactFlow();
  const position = flowToScreenPosition({ x, y });

  return createPortal(
    <GenerationComposer
      id={id}
      data={data}
      isVideo={isVideo}
      position={{ x: position.x, y: position.y + 8 }}
    />,
    document.body,
  );
}

export function GenerationNode({
  id,
  data,
  selected,
  type,
  width,
  height,
  positionAbsoluteX,
  positionAbsoluteY,
}: NodeProps<WorkflowNode>) {
  const { selectOutput, overlayBlocked } = useWorkflowCanvas();
  const isVideo = type === "video-generator";
  const zoom = useStore((state) => state.transform[2]);
  const showComposer = useStore(
    (state) =>
      selected &&
      !state.userSelectionActive &&
      !state.nodes.some((node) => node.selected && node.id !== id),
  );
  const defaultSize = isVideo
    ? getVideoDisplayDimensions(data.aspectRatio ?? "16:9")
    : getImageDisplayDimensions(data.aspectRatio ?? "1:1");
  const previewWidth = width && width > 0 ? width : defaultSize.width;
  const previewHeight = height && height > 0 ? height : defaultSize.height;

  const activeOutput = data.outputs?.find(
    (output) => output.id === data.currentOutputId,
  );
  const hasPreview = Boolean(activeOutput?.imageUrl || activeOutput?.videoUrl);
  const loading = data.status === "queued" || data.status === "running";
  return (
    <div
      className="workflow-generator"
      data-generator-kind={isVideo ? "video" : "image"}
      style={
        {
          width: previewWidth,
          height: previewHeight,
          "--workflow-zoom": zoom,
        } as CSSProperties
      }
    >
      <NodeResizer
        isVisible={selected}
        keepAspectRatio
        minWidth={80}
        minHeight={80}
        lineStyle={{ borderWidth: 8 / zoom, borderColor: "transparent" }}
        handleStyle={{
          backgroundColor: "transparent",
          border: "1px solid transparent",
          borderRadius: 2,
        }}
      />
      <Handle
        type="target"
        position={Position.Left}
        id="image"
        title="输入图片"
        className="workflow-generator-handle"
      />
      <div className="workflow-generator-preview" data-empty={!hasPreview}>
        {isVideo && activeOutput?.videoUrl ? (
          // biome-ignore lint/a11y/useMediaCaption: Generated media has no caption track.
          <video
            src={activeOutput.videoUrl}
            controls
            playsInline
            className="nodrag nowheel h-full w-full object-contain"
            aria-label="生成视频预览"
          />
        ) : activeOutput?.imageUrl ? (
          <img
            src={activeOutput.imageUrl}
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
                  {output.imageUrl ? (
                    <img
                      src={output.imageUrl}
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
              href={activeOutput.videoUrl ?? activeOutput.imageUrl}
              download={isVideo ? "video.mp4" : "image.png"}
            >
              <Download size={12} />
              下载{isVideo ? "视频" : "图片"}
            </a>
          )}
        </div>
      )}
      {!isVideo && (
        <Handle
          type="source"
          position={Position.Right}
          id="image"
          title="输出图片"
          className="workflow-generator-handle"
        />
      )}
      {showComposer && !overlayBlocked && (
        <GenerationComposerOverlay
          id={id}
          data={data}
          isVideo={isVideo}
          x={positionAbsoluteX + previewWidth / 2}
          y={positionAbsoluteY + previewHeight}
        />
      )}
    </div>
  );
}

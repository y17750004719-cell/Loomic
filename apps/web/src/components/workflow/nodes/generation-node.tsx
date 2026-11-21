import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import { getVideoDisplayDimensions } from "@/lib/media-display-dimensions";
import {
  type NodeProps,
  useReactFlow,
  useStore,
  useViewport,
} from "@xyflow/react";
import { Download, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import { GenerationComposer } from "./generation-composer";
import {
  WorkflowNodeFrame,
  WorkflowNodeResizer,
  WorkflowPort,
} from "./workflow-node-frame";

function GenerationComposerOverlay({
  x,
  y,
  composer,
}: {
  x: number;
  y: number;
  composer(position: { x: number; y: number }): ReactNode;
}) {
  useViewport();
  const { flowToScreenPosition } = useReactFlow();
  const position = flowToScreenPosition({ x, y });
  return createPortal(
    composer({ x: position.x, y: position.y + 8 }),
    document.body,
  );
}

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
      composer={(position) => (
        <GenerationComposer
          id={props.id}
          data={props.data}
          isVideo={isVideo}
          position={position}
        />
      )}
    />
  );
}

export function GenerationFrame({
  node: {
    id,
    data,
    selected,
    width,
    height,
    positionAbsoluteX,
    positionAbsoluteY,
  },
  isVideo = false,
  ports,
  composer,
}: {
  node: NodeProps<WorkflowNode>;
  isVideo?: boolean;
  ports: ReactNode;
  composer(position: { x: number; y: number }): ReactNode;
}) {
  const { selectOutput, overlayBlocked } = useWorkflowCanvas();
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
    <WorkflowNodeFrame
      data-generator-kind={isVideo ? "video" : "image"}
      style={{
        width: previewWidth,
        height: previewHeight,
      }}
    >
      <WorkflowNodeResizer selected={selected} />
      {ports}
      <div className="workflow-generator-preview" data-empty={!hasPreview}>
        {activeOutput?.videoUrl ? (
          // biome-ignore lint/a11y/useMediaCaption: Generated media has no caption track.
          <video
            src={activeOutput.videoUrl}
            controls
            playsInline
            className="nowheel h-full w-full object-contain"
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
              download={activeOutput.videoUrl ? "video.mp4" : "image.png"}
            >
              <Download size={12} />
              下载{activeOutput.videoUrl ? "视频" : "图片"}
            </a>
          )}
        </div>
      )}
      {showComposer && !overlayBlocked && (
        <GenerationComposerOverlay
          composer={composer}
          x={positionAbsoluteX + previewWidth / 2}
          y={positionAbsoluteY + previewHeight}
        />
      )}
    </WorkflowNodeFrame>
  );
}

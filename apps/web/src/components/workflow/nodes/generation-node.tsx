import { assetDownloadUrl } from "@/lib/local-media-url";
import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import { getVideoDisplayDimensions } from "@/lib/media-display-dimensions";
import type { NodeProps } from "@xyflow/react";
import { Download, LoaderCircle, Play } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { workflowVideoSrc } from "../hooks/use-workflow-media";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import {
  WorkflowNodeFrame,
  WorkflowNodeResizer,
  WorkflowPort,
} from "./workflow-node-frame";
import { WorkflowOriginalImageButton } from "./workflow-original-image-button";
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
          <VideoPreview
            key={activeOutput.id}
            src={workflowVideoSrc(activeOutput.assetId, activeOutput.videoUrl)}
            selected={selected}
            loading={loading}
          />
        ) : activeOutput?.mimeType.startsWith("image/") ? (
          <WorkflowPreviewImage
            key={activeOutput.assetId}
            assetId={activeOutput.assetId}
            adaptive
            imageWidth={activeOutput.width}
            imageHeight={activeOutput.height}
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
        <div
          className={`nodrag nowheel absolute left-3 right-3 flex items-end justify-between gap-2 ${isVideoOutput ? "bottom-full mb-2" : "bottom-3"}`}
        >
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
            <div className="ml-auto flex items-center gap-1">
              {!isVideo && activeOutput.mimeType.startsWith("image/") && (
                <WorkflowOriginalImageButton
                  assetId={activeOutput.assetId}
                  alt="生成结果"
                />
              )}
              <a
                className="inline-flex items-center gap-1 rounded-lg bg-card/95 px-2 py-1.5 text-xs text-muted-foreground shadow-card hover:text-foreground"
                href={assetDownloadUrl(activeOutput.assetId)}
                download={isVideoOutput ? "video.mp4" : "image.png"}
              >
                <Download size={12} />
                下载{isVideoOutput ? "视频" : "图片"}
              </a>
            </div>
          )}
        </div>
      )}
    </WorkflowNodeFrame>
  );
}

function VideoPreview({
  src,
  selected,
  loading,
}: {
  src: string;
  selected: boolean;
  loading: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  return (
    <>
      {/* biome-ignore lint/a11y/useMediaCaption: Generated media has no caption track. */}
      <video
        ref={video}
        src={src}
        preload={selected ? "metadata" : "none"}
        controls
        playsInline
        className="nowheel h-full w-full object-contain"
        aria-label="生成视频预览"
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onEmptied={() => setPlaying(false)}
        onError={() => setPlaying(false)}
      />
      {!playing && !loading && (
        <button
          type="button"
          aria-label="播放视频"
          className="nodrag nopan absolute top-1/2 left-1/2 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-white hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          onClick={() => {
            void video.current?.play().catch(() => {});
          }}
        >
          <Play size={22} fill="currentColor" aria-hidden="true" />
        </button>
      )}
    </>
  );
}

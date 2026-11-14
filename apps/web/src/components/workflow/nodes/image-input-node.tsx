import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import {
  Handle,
  type NodeProps,
  NodeResizer,
  Position,
  useUpdateNodeInternals,
  useViewport,
} from "@xyflow/react";
import { ArrowUpFromLine, LoaderCircle } from "lucide-react";
import { type CSSProperties, useEffect, useRef } from "react";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";

export function ImageInputNode({
  id,
  data,
  selected,
  width,
  height,
}: NodeProps<WorkflowNode>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { uploadImage, updateNodeData } = useWorkflowCanvas();
  const { zoom } = useViewport();
  const updateNodeInternals = useUpdateNodeInternals();
  const defaultSize = getImageDisplayDimensions(data.aspectRatio ?? "1:1");
  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh the screen-sized port hit area when zoom changes.
  useEffect(() => {
    updateNodeInternals(id);
  }, [id, zoom, updateNodeInternals]);
  return (
    <div
      className="workflow-generator"
      data-node-kind="image-input"
      style={
        {
          width: width ?? defaultSize.width,
          height: height ?? defaultSize.height,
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
      <div className="workflow-generator-preview" data-empty={!data.imageUrl}>
        {data.imageUrl ? (
          <img
            src={data.imageUrl}
            alt={data.fileName ?? "已上传图片"}
            className="h-full w-full object-contain"
            onLoad={(event) => {
              const image = event.currentTarget;
              if (image.naturalWidth > 0 && image.naturalHeight > 0)
                updateNodeData(id, {
                  aspectRatio: `${image.naturalWidth}:${image.naturalHeight}`,
                });
            }}
            onError={() =>
              updateNodeData(id, {
                imageUrl: undefined,
                error: "图片加载失败，请重新上传。",
              })
            }
          />
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={data.uploading === true}
            className="nodrag flex h-full w-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-60"
          >
            {data.uploading === true ? (
              <LoaderCircle
                size={18}
                className="animate-spin"
                aria-hidden="true"
              />
            ) : (
              <ArrowUpFromLine size={18} aria-hidden="true" />
            )}
            {data.uploading === true ? "正在上传" : "上传图片"}
          </button>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) uploadImage(id, file);
            event.currentTarget.value = "";
          }}
        />
        {data.error && (
          <p
            role="alert"
            className="absolute inset-x-3 bottom-3 rounded-md bg-card/95 p-2 text-xs text-destructive"
          >
            {data.error}
          </p>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        id="image"
        title="输出图片"
        className="workflow-handle"
      />
    </div>
  );
}

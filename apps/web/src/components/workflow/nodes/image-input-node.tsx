import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import type { NodeProps } from "@xyflow/react";
import { ArrowUpFromLine, LoaderCircle } from "lucide-react";
import { useRef, useState } from "react";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import {
  WorkflowNodeFrame,
  WorkflowNodeResizer,
  WorkflowPort,
} from "./workflow-node-frame";
import { WorkflowOriginalImageButton } from "./workflow-original-image-button";
import { WorkflowPreviewImage } from "./workflow-preview-image";

const previewLoadError = "图片加载失败，请重新上传。";

export function ImageInputNode({
  id,
  data,
  selected,
  width,
  height,
}: NodeProps<WorkflowNode>) {
  const [failedAssetId, setFailedAssetId] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);
  const { uploadImage, updateNodeData, runImageAction } = useWorkflowCanvas();
  const defaultSize = getImageDisplayDimensions(data.aspectRatio ?? "1:1");
  return (
    <WorkflowNodeFrame
      data-node-kind="image-input"
      style={{
        width: width ?? defaultSize.width,
        height: height ?? defaultSize.height,
      }}
    >
      <WorkflowNodeResizer selected={selected} />
      <div
        className="workflow-generator-preview"
        data-empty={!data.assetId && !data.imageUrl}
      >
        {data.assetId &&
        (failedAssetId !== data.assetId || data.uploading === true) ? (
          <WorkflowPreviewImage
            key={data.assetId}
            assetId={data.assetId}
            adaptive
            alt={data.fileName ?? "已上传图片"}
            className="h-full w-full object-contain"
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
              if (naturalWidth <= 0 || naturalHeight <= 0) return;
              const clearPreviewError = data.error === previewLoadError;
              if (clearPreviewError || !data.aspectRatio) {
                updateNodeData(id, {
                  ...(clearPreviewError ? { error: undefined } : {}),
                  ...(!data.aspectRatio
                    ? { aspectRatio: `${naturalWidth}:${naturalHeight}` }
                    : {}),
                });
              }
            }}
            onError={() => {
              setFailedAssetId(data.assetId);
              updateNodeData(id, {
                imageUrl: undefined,
                error: previewLoadError,
              });
            }}
          />
        ) : !data.assetId && data.imageUrl ? (
          <img
            src={data.imageUrl}
            alt={data.fileName ?? "已上传图片"}
            className="h-full w-full object-contain"
          />
        ) : data.imageAction ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            {data.status === "failed" || data.status === "idle" ? (
              <button
                type="button"
                className="nodrag rounded-md border border-border px-3 py-1.5 hover:bg-muted"
                onClick={() => {
                  if (data.imageAction)
                    void runImageAction?.(data.imageAction, id);
                }}
              >
                重试
              </button>
            ) : (
              <output className="flex items-center gap-2">
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 motion-safe:animate-spin"
                />
                {data.imageAction.kind === "expand"
                  ? data.status === "running"
                    ? "正在扩图…"
                    : "扩图排队中…"
                  : data.imageAction.kind === "upscale"
                    ? data.status === "running"
                      ? "正在高清处理…"
                      : "高清排队中…"
                    : data.status === "running"
                      ? "正在处理图片…"
                      : "等待处理图片…"}
              </output>
            )}
          </div>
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
      {selected && data.assetId && failedAssetId !== data.assetId && (
        <div className="nodrag nowheel absolute bottom-3 right-3">
          <WorkflowOriginalImageButton
            assetId={data.assetId}
            alt={data.fileName ?? "已上传图片"}
          />
        </div>
      )}
      <WorkflowPort type="source" id="image" title="输出图片" />
    </WorkflowNodeFrame>
  );
}

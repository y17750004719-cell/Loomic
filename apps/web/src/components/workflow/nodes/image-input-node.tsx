import { Handle, type NodeProps, Position } from "@xyflow/react";
import {
  ArrowUpFromLine,
  Image as ImageIcon,
  LoaderCircle,
} from "lucide-react";
import { useRef } from "react";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import { NodeFrame, NodeHeading } from "./base-node";

export function ImageInputNode({
  id,
  data,
  selected,
}: NodeProps<WorkflowNode>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { uploadImage, availableImages, useExistingImage } =
    useWorkflowCanvas();
  return (
    <NodeFrame selected={selected} tone="green">
      <NodeHeading icon={<ImageIcon size={15} />} title="图片素材" />
      <div className="workflow-node-content">
        {data.imageUrl ? (
          <div className="relative overflow-hidden rounded-md bg-muted">
            <img
              src={data.imageUrl}
              alt={data.fileName ?? "已上传图片"}
              className="max-h-48 w-full object-contain"
            />
            <p className="truncate px-2 py-1 text-[11px] text-muted-foreground">
              {data.fileName ?? "图片素材"}
            </p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={data.uploading === true}
            className="nodrag flex min-h-28 w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border bg-muted/50 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-60"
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
        <div className="nodrag mt-2 flex gap-2">
          {data.assetId && (
            <button
              type="button"
              disabled={data.uploading === true}
              onClick={() => inputRef.current?.click()}
              className="shrink-0 rounded border border-border px-2 py-1.5 text-xs hover:bg-muted"
            >
              更换图片
            </button>
          )}
          <select
            aria-label="从画布素材选择"
            value=""
            disabled={availableImages.length === 0 || data.uploading === true}
            onChange={(event) =>
              useExistingImage(id, event.currentTarget.value)
            }
            className="min-w-0 flex-1 rounded border border-input bg-background px-1 py-1.5 text-xs disabled:opacity-50"
          >
            <option value="">从画布素材选择</option>
            {availableImages.map((image) => (
              <option key={image.assetId} value={image.assetId}>
                {image.label}
              </option>
            ))}
          </select>
        </div>
        {data.error && (
          <p
            role="alert"
            className="mt-2 text-[11px] leading-4 text-destructive"
          >
            {data.error}
          </p>
        )}
      </div>
      <Handle
        type="source"
        position={Position.Right}
        id="image"
        className="workflow-handle"
      />
    </NodeFrame>
  );
}

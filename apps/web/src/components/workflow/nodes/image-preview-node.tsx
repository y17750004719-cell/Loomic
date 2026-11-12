import { Handle, type NodeProps, Position } from "@xyflow/react";
import { Download, Image as ImageIcon } from "lucide-react";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import { NodeFrame, NodeHeading } from "./base-node";

export function ImagePreviewNode({ id, selected }: NodeProps<WorkflowNode>) {
  const { resolveIncomingImages } = useWorkflowCanvas();
  const image = resolveIncomingImages(id)[0];
  return (
    <NodeFrame selected={selected} tone="green">
      <Handle
        type="target"
        position={Position.Left}
        id="image"
        className="workflow-handle"
      />
      <NodeHeading icon={<ImageIcon size={15} />} title="图片预览" />
      <div className="workflow-node-content">
        {image?.imageUrl ? (
          <>
            <img
              src={image.imageUrl}
              alt={image.label}
              className="max-h-56 w-full rounded-md bg-muted object-contain"
            />
            <a
              href={image.imageUrl}
              download
              target="_blank"
              rel="noreferrer"
              className="nodrag inline-flex min-h-8 items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <Download size={13} aria-hidden="true" />
              下载
            </a>
          </>
        ) : (
          <div className="flex min-h-28 items-center justify-center rounded-md bg-muted/60 text-xs text-muted-foreground">
            连接图片节点以预览
          </div>
        )}
      </div>
    </NodeFrame>
  );
}

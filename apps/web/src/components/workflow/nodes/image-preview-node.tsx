import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import type { NodeProps } from "@xyflow/react";
import { Download } from "lucide-react";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import {
  WorkflowNodeFrame,
  WorkflowNodeResizer,
  WorkflowPort,
} from "./workflow-node-frame";

export function ImagePreviewNode({
  id,
  data,
  selected,
  width,
  height,
}: NodeProps<WorkflowNode>) {
  const { resolveIncomingImages } = useWorkflowCanvas();
  const image = resolveIncomingImages(id)[0];
  const defaultSize = getImageDisplayDimensions("1:1");
  return (
    <WorkflowNodeFrame
      aria-label={data.label}
      data-node-kind="image-preview"
      style={{
        width: width ?? defaultSize.width,
        height: height ?? defaultSize.height,
      }}
    >
      <WorkflowNodeResizer selected={selected} />
      <WorkflowPort type="target" id="image" title="接收图片" />
      <div className="workflow-generator-preview" data-empty={!image?.imageUrl}>
        {image?.imageUrl ? (
          <img
            src={image.imageUrl}
            alt={image.label}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="sr-only">连接图片节点以预览</span>
        )}
      </div>
      {selected && image?.imageUrl && (
        <a
          href={image.imageUrl}
          download
          className="nodrag absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-lg bg-card/95 px-2 py-1.5 text-xs text-muted-foreground shadow-card hover:text-foreground"
        >
          <Download size={12} aria-hidden="true" />
          下载图片
        </a>
      )}
    </WorkflowNodeFrame>
  );
}

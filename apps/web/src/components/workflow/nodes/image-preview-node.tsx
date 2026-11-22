import { getImageDisplayDimensions } from "@/lib/media-display-dimensions";
import type { NodeProps } from "@xyflow/react";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";
import {
  WorkflowNodeFrame,
  WorkflowNodeResizer,
  WorkflowPort,
} from "./workflow-node-frame";
import { WorkflowOriginalImageButton } from "./workflow-original-image-button";
import { WorkflowPreviewImage } from "./workflow-preview-image";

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
        width: width && width > 0 ? width : defaultSize.width,
        height: height && height > 0 ? height : defaultSize.height,
      }}
    >
      <WorkflowNodeResizer selected={selected} />
      <WorkflowPort type="target" id="image" title="接收图片" />
      <div className="workflow-generator-preview" data-empty={!image}>
        {image ? (
          <WorkflowPreviewImage
            key={image.assetId}
            assetId={image.assetId}
            adaptive
            alt={image.label}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="sr-only">连接图片节点以预览</span>
        )}
      </div>
      {selected && image && (
        <div className="nodrag nowheel absolute bottom-3 right-3">
          <WorkflowOriginalImageButton
            assetId={image.assetId}
            alt={image.label}
          />
        </div>
      )}
    </WorkflowNodeFrame>
  );
}

import { assetDownloadUrl } from "@/lib/local-media-url";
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
        <div className="nodrag nowheel absolute bottom-3 right-3 flex items-center gap-1">
          <WorkflowOriginalImageButton
            assetId={image.assetId}
            alt={image.label}
          />
          <a
            href={assetDownloadUrl(image.assetId)}
            download
            className="inline-flex items-center gap-1 rounded-lg bg-card/95 px-2 py-1.5 text-xs text-muted-foreground shadow-card hover:text-foreground"
          >
            <Download size={12} aria-hidden="true" />
            下载图片
          </a>
        </div>
      )}
    </WorkflowNodeFrame>
  );
}

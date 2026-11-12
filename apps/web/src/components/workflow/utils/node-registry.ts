import type { NodeTypes } from "@xyflow/react";
import { GenerationNode } from "../nodes/generation-node";
import { ImageInputNode } from "../nodes/image-input-node";
import { ImagePreviewNode } from "../nodes/image-preview-node";

export const nodeTypes: NodeTypes = {
  "image-input": ImageInputNode,
  "image-generator": GenerationNode,
  "video-generator": GenerationNode,
  "image-preview": ImagePreviewNode,
};

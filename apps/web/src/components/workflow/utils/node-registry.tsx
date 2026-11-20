import { type NodeTypes, useReactFlow } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import { createElement } from "react";
import type { ComponentType } from "react";
import { GenerationNode } from "../nodes/generation-node";
import { ImageInputNode } from "../nodes/image-input-node";
import { ImagePreviewNode } from "../nodes/image-preview-node";

import { addonNodes } from "@/providers/addon-nodes";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";

const addonNodeTypes = Object.fromEntries(
  addonNodes.map((node) => [
    node.type,
    function AddonNode(props: NodeProps) {
      const { addonHost, addonCanvasContexts } = useWorkflowCanvas();
      const Component = node.component as ComponentType<
        Record<string, unknown>
      >;
      return createElement(Component, {
        ...props,
        host: addonHost,
        canvasState: addonCanvasContexts[node.manifest.id],
      });
    },
  ]),
);

function UnknownWorkflowNode({ id, type }: NodeProps<WorkflowNode>) {
  const { deleteElements } = useReactFlow<WorkflowNode>();
  return (
    <article className="w-64 space-y-2 rounded border border-dashed border-border bg-card p-3 text-sm">
      <strong>此节点来自未安装的插件</strong>
      <p className="break-all text-xs text-muted-foreground">{type}</p>
      <button
        type="button"
        className="nodrag rounded border border-border px-2 py-1 text-xs"
        onClick={() => void deleteElements({ nodes: [{ id }] })}
      >
        删除节点
      </button>
    </article>
  );
}

const knownNodeTypes: NodeTypes = {
  ...addonNodeTypes,
  "image-input": ImageInputNode,
  "image-generator": GenerationNode,
  "video-generator": GenerationNode,
  "image-preview": ImagePreviewNode,
};

export const nodeTypes: NodeTypes = new Proxy(knownNodeTypes, {
  get(target, property, receiver) {
    if (typeof property !== "string")
      return Reflect.get(target, property, receiver);
    return Reflect.get(target, property, receiver) ?? UnknownWorkflowNode;
  },
});

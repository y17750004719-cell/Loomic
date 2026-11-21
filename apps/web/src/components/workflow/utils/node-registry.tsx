import type { CanvasNodeUi, NodeDescriptor } from "@loomic/addon-sdk";
import {
  type NodeTypes,
  useReactFlow,
  useUpdateNodeInternals,
} from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import {
  type ComponentType,
  type ReactElement,
  type ReactNode,
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
} from "react";
import { AddonGenerationFrame } from "../nodes/addon-generation-frame";
import { GenerationNode } from "../nodes/generation-node";
import { ImageInputNode } from "../nodes/image-input-node";
import { ImagePreviewNode } from "../nodes/image-preview-node";
import { WorkflowNodeFrame, WorkflowPort } from "../nodes/workflow-node-frame";

import { addonNodes } from "@/providers/addon-nodes";
import type { WorkflowNode } from "../types";
import { useWorkflowCanvas } from "../workflow-context";

const PortContext = createContext<{
  inputs: ReadonlySet<string>;
  connectable: boolean;
}>({ inputs: new Set(), connectable: false });

const GenerationContext = createContext<{
  node: NodeProps;
  descriptor?: NodeDescriptor | undefined;
} | null>(null);

const canvasUi: CanvasNodeUi<ReactNode, ReactElement> = {
  Generation(content) {
    const context = useContext(GenerationContext);
    if (!context) return <></>;
    return (
      <AddonGenerationFrame
        node={context.node as NodeProps<WorkflowNode>}
        descriptor={context.descriptor}
        content={content}
      />
    );
  },
  InputRow({ portId, label, children }) {
    const { inputs, connectable } = useContext(PortContext);
    return (
      <div className="workflow-input-row">
        {inputs.has(portId) && (
          <WorkflowPort
            type="target"
            id={portId}
            title={label}
            connectable={connectable}
          />
        )}
        {children}
      </div>
    );
  },
  ImageOutputPort({ connectable, label }) {
    const ports = useContext(PortContext);
    return (
      <WorkflowPort
        type="source"
        id="image"
        title={label}
        connectable={connectable && ports.connectable}
      />
    );
  },
};

function AddonNodeFrame({
  node,
  descriptor,
  children,
}: {
  node: NodeProps;
  descriptor: NodeDescriptor | undefined;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const updateNodeInternals = useUpdateNodeInternals();
  const id = node.id;
  useLayoutEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let lastLayout: string | undefined;
    const measure = () => {
      const layout = JSON.stringify(
        Array.from(
          frame.querySelectorAll<HTMLElement>(".workflow-handle"),
          (port) => [
            port.dataset.handleid,
            port.dataset.handlepos,
            port.offsetLeft,
            port.offsetTop,
          ],
        ),
      );
      if (layout === lastLayout) return;
      lastLayout = layout;
      updateNodeInternals(id);
    };
    // The canvas observes node dimensions. Port positions can change without a node resize.
    const changes = new MutationObserver(measure);
    changes.observe(frame, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    frame.addEventListener("load", measure, true);
    measure();
    return () => {
      changes.disconnect();
      frame.removeEventListener("load", measure, true);
    };
  }, [id, updateNodeInternals]);

  const ports =
    descriptor?.getPorts?.({ type: descriptor.type, data: node.data }) ??
    descriptor?.ports;
  return (
    <WorkflowNodeFrame
      ref={ref}
      className="bg-card text-card-foreground shadow-card"
    >
      <PortContext.Provider
        value={{
          inputs: new Set(ports?.map((port) => port.input)),
          connectable: node.isConnectable,
        }}
      >
        {children}
      </PortContext.Provider>
    </WorkflowNodeFrame>
  );
}

const addonNodeTypes = Object.fromEntries(
  addonNodes.map((node) => [
    node.type,
    function AddonNode(props: NodeProps) {
      const { addonHost, addonCanvasContexts } = useWorkflowCanvas();
      const Component = node.component as ComponentType<
        Record<string, unknown>
      >;
      const content = (
        <Component
          {...props}
          host={addonHost}
          canvasState={addonCanvasContexts[node.manifest.id]}
          {...(node.canvasFrame ? { canvasUi } : {})}
        />
      );
      if (node.canvasFrame === "generation") {
        return (
          <GenerationContext.Provider
            value={{ node: props, descriptor: node.descriptor }}
          >
            {content}
          </GenerationContext.Provider>
        );
      }
      return node.canvasFrame ? (
        <AddonNodeFrame node={props} descriptor={node.descriptor}>
          {content}
        </AddonNodeFrame>
      ) : (
        content
      );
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

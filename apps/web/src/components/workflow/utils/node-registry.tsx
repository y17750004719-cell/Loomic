import { ComposerBoundaryContext } from "@/components/canvas/composer-boundary";
import type { CanvasNodeUi, NodeDescriptor } from "@loomic/addon-sdk";
import {
  type InternalNode,
  type NodeTypes,
  useReactFlow,
  useStore,
  useUpdateNodeInternals,
  useViewport,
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
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  AddonGenerationComposer,
  AddonGenerationFrame,
} from "../nodes/addon-generation-frame";
import { GenerationComposer } from "../nodes/generation-composer";
import { GenerationNode, generationFrameSize } from "../nodes/generation-node";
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

const ComposerPositionContext = createContext<{ x: number; y: number } | null>(
  null,
);

const canvasUi: CanvasNodeUi<ReactNode, ReactElement> = {
  Generation(content) {
    const context = useContext(GenerationContext);
    const position = useContext(ComposerPositionContext);
    if (!context) return <></>;
    if (position) {
      return (
        <AddonGenerationComposer
          node={context.node as NodeProps<WorkflowNode>}
          content={content}
          position={position}
        />
      );
    }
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

const generationAddonTypes = new Set(
  addonNodes
    .filter((addon) => addon.canvasFrame === "generation")
    .map((addon) => addon.type),
);

export function SelectedGenerationComposer() {
  const { overlayBlocked } = useWorkflowCanvas();
  const node = useStore((state) => {
    if (state.userSelectionActive) return;
    let selected: WorkflowNode | undefined;
    for (const candidate of state.nodes as WorkflowNode[]) {
      if (!candidate.selected) continue;
      if (selected) return;
      selected = candidate;
    }
    if (
      selected &&
      (selected.type === "image-generator" ||
        selected.type === "video-generator" ||
        generationAddonTypes.has(selected.type))
    ) {
      return state.nodeLookup.get(selected.id) as InternalNode<WorkflowNode>;
    }
  });
  if (!node || overlayBlocked) return null;
  return <GenerationComposerOverlay key={node.id} node={node} />;
}

function GenerationComposerOverlay({
  node,
}: { node: InternalNode<WorkflowNode> }) {
  const { composerBoundaryRef } = useWorkflowCanvas();
  const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    setPortalTarget(composerBoundaryRef?.current ?? null);
  }, [composerBoundaryRef]);
  const viewport = useViewport();
  if (composerBoundaryRef && !portalTarget) return null;

  const isVideo = node.type === "video-generator";
  const { x, y } = node.internals.positionAbsolute;
  const size = generationFrameSize({ ...node, ...node.measured }, isVideo);
  const position = {
    x: viewport.x + (x + size.width / 2) * viewport.zoom,
    y: viewport.y + (y + size.height) * viewport.zoom + 8,
  };
  const AddonNode = addonNodeTypes[node.type];
  return createPortal(
    <ComposerBoundaryContext.Provider
      value={composerBoundaryRef ? { boundaryRef: composerBoundaryRef } : null}
    >
      {AddonNode ? (
        <ComposerPositionContext.Provider value={position}>
          <AddonNode
            {...node}
            {...size}
            selected
            dragging={node.dragging ?? false}
            draggable={node.draggable ?? true}
            selectable={node.selectable ?? true}
            deletable={node.deletable ?? true}
            isConnectable={node.connectable ?? true}
            zIndex={node.internals.z}
            positionAbsoluteX={x}
            positionAbsoluteY={y}
          />
        </ComposerPositionContext.Provider>
      ) : (
        <GenerationComposer
          id={node.id}
          data={node.data}
          isVideo={isVideo}
          position={position}
        />
      )}
    </ComposerBoundaryContext.Provider>,
    portalTarget ?? document.body,
  );
}

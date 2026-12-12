import {
  type Connection,
  Handle,
  NodeResizer,
  Position,
  type ReactFlowState,
  useNodeId,
  useStore,
} from "@xyflow/react";
import {
  type CSSProperties,
  type ComponentProps,
  type ReactNode,
  useContext,
  useImperativeHandle,
  useRef,
} from "react";
import { useSyncNodeHandleInternals } from "../hooks/use-sync-node-handle-internals";
import { WorkflowCanvasContext } from "../workflow-context";

export function WorkflowNodeFrame({
  className,
  style,
  ref,
  observeHandleMutations,
  header,
  children,
  ...props
}: ComponentProps<"div"> & {
  observeHandleMutations?: boolean | undefined;
  header?: ReactNode;
}) {
  const zoom = useStore((state) => state.transform[2]);
  const frameRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => frameRef.current as HTMLDivElement, []);
  useSyncNodeHandleInternals(frameRef, {
    observeMutations: observeHandleMutations,
  });
  return (
    <div
      {...props}
      ref={frameRef}
      className={
        className ? `workflow-node-frame ${className}` : "workflow-node-frame"
      }
      style={{ ...style, "--workflow-zoom": zoom } as CSSProperties}
    >
      {header}
      {children}
    </div>
  );
}

export function WorkflowNodeResizer({
  selected,
  keepAspectRatio = true,
  minWidth = 80,
  minHeight = 80,
}: {
  selected: boolean;
  keepAspectRatio?: boolean;
  minWidth?: number;
  minHeight?: number;
}) {
  const zoom = useStore((state) => state.transform[2]);
  return (
    <NodeResizer
      isVisible={selected}
      keepAspectRatio={keepAspectRatio}
      minWidth={minWidth}
      minHeight={minHeight}
      lineStyle={{ borderWidth: 8 / zoom, borderColor: "transparent" }}
      handleStyle={{
        backgroundColor: "transparent",
        border: "1px solid transparent",
        borderRadius: 2,
      }}
    />
  );
}

function selectActiveConnectionStartKey(state: ReactFlowState): string | null {
  const start =
    state.connection?.fromHandle ?? state.connectionClickStartHandle;
  return start ? `${start.type}\0${start.nodeId}\0${start.id ?? ""}` : null;
}

export function WorkflowPort({
  type,
  id,
  connectedHandleIds,
  title,
  connectable = true,
  hidden = false,
}: {
  type: "source" | "target";
  id: string;
  connectedHandleIds?: readonly string[] | undefined;
  title?: string | undefined;
  connectable?: boolean;
  hidden?: boolean;
}) {
  const nodeId = useNodeId();
  const connected = useStore((state) => {
    const connections = state.connectionLookup.get(`${nodeId}-${type}`);
    if (!connections) return false;
    for (const connection of connections.values()) {
      const handle =
        type === "source" ? connection.sourceHandle : connection.targetHandle;
      if (
        connection[type] === nodeId &&
        ((handle || "image") === id ||
          (handle && connectedHandleIds?.includes(handle)))
      )
        return true;
    }
    return false;
  });
  const start = useStore(selectActiveConnectionStartKey);
  const isValidConnection = useContext(
    WorkflowCanvasContext,
  )?.isValidConnection;
  let candidate: Connection | undefined;
  if (start && nodeId && connectable && !hidden) {
    const [startType, startNode, startHandle] = start.split("\0");
    if (startNode && startNode !== nodeId && startType !== type) {
      candidate =
        type === "target"
          ? {
              source: startNode,
              sourceHandle: startHandle || null,
              target: nodeId,
              targetHandle: id,
            }
          : {
              source: nodeId,
              sourceHandle: id,
              target: startNode,
              targetHandle: startHandle || null,
            };
    }
  }
  return (
    <Handle
      type={type}
      position={type === "target" ? Position.Left : Position.Right}
      id={id}
      title={title}
      className="workflow-handle"
      data-connected={connected ? "true" : undefined}
      data-connection-candidate={
        candidate && (isValidConnection?.(candidate) ?? true)
          ? "valid"
          : undefined
      }
      style={
        hidden
          ? { opacity: 0, visibility: "hidden", pointerEvents: "none" }
          : undefined
      }
      isConnectable={connectable}
      isConnectableStart={connectable}
      isConnectableEnd={connectable}
    >
      <span aria-hidden="true" className="workflow-handle-dot" />
    </Handle>
  );
}

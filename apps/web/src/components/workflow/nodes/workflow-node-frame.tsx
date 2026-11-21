import { Handle, NodeResizer, Position, useStore } from "@xyflow/react";
import type { CSSProperties, ComponentProps } from "react";

export function WorkflowNodeFrame({
  className,
  style,
  ...props
}: ComponentProps<"div">) {
  const zoom = useStore((state) => state.transform[2]);
  return (
    <div
      {...props}
      className={
        className ? `workflow-node-frame ${className}` : "workflow-node-frame"
      }
      style={{ ...style, "--workflow-zoom": zoom } as CSSProperties}
    />
  );
}

export function WorkflowNodeResizer({ selected }: { selected: boolean }) {
  const zoom = useStore((state) => state.transform[2]);
  return (
    <NodeResizer
      isVisible={selected}
      keepAspectRatio
      minWidth={80}
      minHeight={80}
      lineStyle={{ borderWidth: 8 / zoom, borderColor: "transparent" }}
      handleStyle={{
        backgroundColor: "transparent",
        border: "1px solid transparent",
        borderRadius: 2,
      }}
    />
  );
}

export function WorkflowPort({
  type,
  id,
  title,
  connectable = true,
  hidden = false,
}: {
  type: "source" | "target";
  id: string;
  title?: string | undefined;
  connectable?: boolean;
  hidden?: boolean;
}) {
  return (
    <Handle
      type={type}
      position={type === "target" ? Position.Left : Position.Right}
      id={id}
      title={title}
      className="workflow-handle"
      style={
        hidden ? { visibility: "hidden", pointerEvents: "none" } : undefined
      }
      isConnectable={connectable}
      isConnectableStart={connectable}
      isConnectableEnd={connectable}
    />
  );
}

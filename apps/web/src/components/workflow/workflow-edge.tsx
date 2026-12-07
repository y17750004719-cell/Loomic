"use client";

import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  type XYPosition,
  getBezierPath,
  useReactFlow,
  useStore,
} from "@xyflow/react";
import { Scissors } from "lucide-react";
import { FlowEdge } from "../ui/motif/flow-edge";

export function WorkflowFlowEdge({
  id,
  source,
  target,
  selected,
  style,
  interactionWidth,
  markerStart,
  markerEnd,
  ...geometry
}: EdgeProps) {
  const active = useStore(({ nodeLookup }) => {
    const sourceState = nodeLookup.get(source)?.data.status;
    const targetState = nodeLookup.get(target)?.data.status;
    return (
      sourceState === "queued" ||
      sourceState === "running" ||
      targetState === "queued" ||
      targetState === "running"
    );
  });
  const [path] = getBezierPath(geometry);
  const strokeWidth =
    typeof style?.strokeWidth === "number" ? style.strokeWidth : 2;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={interactionWidth ?? 20}
        {...(markerStart ? { markerStart } : {})}
        {...(markerEnd ? { markerEnd } : {})}
        style={{
          stroke: selected
            ? "var(--xy-edge-stroke-selected)"
            : "var(--edge-track)",
          strokeOpacity: selected ? 1 : 0.32,
          strokeWidth,
          ...style,
        }}
      />
      <FlowEdge
        path={path}
        active={active}
        sourceX={geometry.sourceX}
        sourceY={geometry.sourceY}
        targetX={geometry.targetX}
        targetY={geometry.targetY}
        strokeWidth={strokeWidth}
      />
    </>
  );
}

export function WorkflowEdgeDeleteButton({
  id,
  position,
  onDelete,
}: {
  id: string;
  position: XYPosition;
  onDelete: () => void;
}) {
  const { deleteElements } = useReactFlow();
  return (
    <EdgeLabelRenderer>
      <button
        type="button"
        aria-label="删除连线"
        title="删除连线"
        className="workflow-edge-delete nodrag nopan nokey"
        style={{
          transform: `translate(-50%, -50%) translate(${position.x}px, ${position.y}px)`,
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          void deleteElements({ edges: [{ id }] });
          onDelete();
        }}
      >
        <Scissors size={14} aria-hidden="true" />
      </button>
    </EdgeLabelRenderer>
  );
}

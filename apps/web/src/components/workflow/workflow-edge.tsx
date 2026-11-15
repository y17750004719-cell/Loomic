"use client";

import {
  EdgeLabelRenderer,
  type XYPosition,
  useReactFlow,
} from "@xyflow/react";
import { Scissors } from "lucide-react";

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

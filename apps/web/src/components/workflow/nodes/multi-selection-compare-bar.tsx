"use client";

import {
  ImageCompareLightbox,
  type ImageComparePair,
} from "@/components/chat/image-compare-lightbox";
import { getNodesBounds, useStore, useViewport } from "@xyflow/react";
import type { Edge } from "@xyflow/react";
import { SplitSquareHorizontal } from "lucide-react";
import { useLayoutEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { WorkflowNode } from "../types";
import { resolveDualSelectionCompare } from "../utils/image-compare";
import { useWorkflowCanvas } from "../workflow-context";
import {
  WORKFLOW_TOOLBAR_GAP,
  workflowToolbarAnchorTop,
} from "./workflow-node-label";

export function MultiSelectionCompareBar({
  edges,
  hideToolbar,
  nodeDragging,
}: {
  edges: readonly Edge[];
  hideToolbar: boolean;
  nodeDragging: boolean;
}) {
  const { composerBoundaryRef, overlayBlocked, layerFrames } =
    useWorkflowCanvas();
  const nodes = useStore((state) =>
    state.userSelectionActive ? undefined : (state.nodes as WorkflowNode[]),
  );
  const [boundary, setBoundary] = useState<HTMLDivElement | null>(null);
  const [comparison, setComparison] = useState<ImageComparePair>();
  useLayoutEffect(() => {
    setBoundary(composerBoundaryRef?.current ?? null);
  }, [composerBoundaryRef]);

  const available =
    !overlayBlocked &&
    !hideToolbar &&
    !nodeDragging &&
    !layerFrames?.editingFrameId;
  const pair = useMemo(
    () =>
      available && nodes ? resolveDualSelectionCompare(nodes, edges) : null,
    [available, nodes, edges],
  );

  return (
    <>
      {pair && nodes && boundary && (
        <MultiSelectionCompareButton
          boundary={boundary}
          nodes={nodes}
          onCompare={() => setComparison(pair)}
        />
      )}
      {comparison && (
        <ImageCompareLightbox
          {...comparison}
          onClose={() => setComparison(undefined)}
        />
      )}
    </>
  );
}

function MultiSelectionCompareButton({
  boundary,
  nodes,
  onCompare,
}: {
  boundary: HTMLDivElement;
  nodes: WorkflowNode[];
  onCompare: () => void;
}) {
  const nodeLookup = useStore((state) => state.nodeLookup);
  const { x, y, zoom } = useViewport();
  const bounds = getNodesBounds(
    nodes.filter((node) => node.selected),
    {
      nodeLookup,
    },
  );
  const left = x + bounds.x * zoom;
  const top = y + bounds.y * zoom;
  const right = left + bounds.width * zoom;
  const bottom = top + bounds.height * zoom;
  if (
    top >= boundary.clientHeight ||
    bottom <= 0 ||
    left >= boundary.clientWidth ||
    right <= 0
  )
    return null;

  return createPortal(
    <button
      type="button"
      className="nodrag nopan nowheel pointer-events-auto absolute z-[101] flex h-[42px] w-36 max-w-[calc(100%-16px)] -translate-x-1/2 items-center justify-center gap-1.5 rounded-xl border border-border bg-card/95 px-2 text-foreground text-xs shadow-card backdrop-blur-lg hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={{
        left: (left + right) / 2,
        top: workflowToolbarAnchorTop(top, zoom) - 42 - WORKFLOW_TOOLBAR_GAP,
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      }}
      onWheel={(event) => event.stopPropagation()}
      onClick={onCompare}
    >
      <SplitSquareHorizontal size={16} aria-hidden="true" />
      对比两张图
    </button>,
    boundary,
  );
}

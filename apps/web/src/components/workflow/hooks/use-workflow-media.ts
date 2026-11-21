import { localMediaUrl } from "@/lib/local-media-url";
import { useCallback } from "react";
import type { WorkflowGraph } from "./use-workflow-graph";

export function useWorkflowMedia(graph: WorkflowGraph) {
  const { nodesRef, updateNodeData } = graph;
  const selectOutput = useCallback(
    (nodeId: string, outputId: string) => {
      const node = nodesRef.current.find((item) => item.id === nodeId);
      if (node?.data.outputs?.some((item) => item.id === outputId))
        updateNodeData(nodeId, { currentOutputId: outputId });
    },
    [updateNodeData, nodesRef],
  );
  return { selectOutput };
}

export function workflowVideoSrc(assetId: string, videoUrl?: string) {
  return videoUrl || localMediaUrl("", assetId);
}

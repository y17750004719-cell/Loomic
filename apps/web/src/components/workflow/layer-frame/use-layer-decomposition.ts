import { useCallback } from "react";
import type { WorkflowCanvasContextValue } from "../types";

export function useLayerDecomposition(
  runImageAction: WorkflowCanvasContextValue["runImageAction"],
) {
  return useCallback(
    async (
      sourceNodeId: string,
      imageAssetId: string,
      aspectRatio: string,
      note?: string,
    ) => {
      if (!runImageAction) throw new Error("拆图层工具暂不可用。");
      await runImageAction(
        { kind: "decompose", sourceNodeId, imageAssetId, note },
        undefined,
        { targetAspectRatio: aspectRatio },
      );
    },
    [runImageAction],
  );
}

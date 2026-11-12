import { sanitizeErrorMessage } from "@/lib/error-message";
import { fetchWorkflowCanvas } from "@/lib/server-api";
import { useEffect } from "react";
import type { WorkflowCanvasProps } from "../types";
import type { WorkflowGraph } from "./use-workflow-graph";

export function useWorkflowRecovery(
  { canvas, accessToken }: Pick<WorkflowCanvasProps, "canvas" | "accessToken">,
  { nodesRef, updateNodeData }: WorkflowGraph,
) {
  useEffect(() => {
    const unresolved = canvas.content.nodes.filter(
      (node) =>
        (node.type === "image-generator" || node.type === "video-generator") &&
        !node.data.jobId &&
        ["queued", "running"].includes(String(node.data.status)),
    );
    if (!unresolved.length) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout>;
    const recover = async () => {
      try {
        const { canvas: recovered } = await fetchWorkflowCanvas(
          accessToken,
          canvas.id,
          true,
        );
        if (cancelled) return;
        for (const node of unresolved) {
          const current = nodesRef.current.find((item) => item.id === node.id);
          if (
            !current ||
            current.data.jobId ||
            !["queued", "running"].includes(String(current.data.status))
          )
            continue;
          const result = recovered.content.nodes.find(
            (item) => item.id === node.id,
          );
          updateNodeData(node.id, {
            jobId:
              typeof result?.data.jobId === "string"
                ? result.data.jobId
                : undefined,
            status: result?.data.jobId ? "queued" : "idle",
            error: undefined,
          });
        }
      } catch (error) {
        if (cancelled) return;
        for (const node of unresolved)
          updateNodeData(node.id, {
            error: sanitizeErrorMessage(error, "任务恢复暂时失败，正在重试。"),
          });
        retry = setTimeout(() => void recover(), 3000);
      }
    };
    void recover();
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, [accessToken, canvas.id, canvas.content.nodes, nodesRef, updateNodeData]);
}

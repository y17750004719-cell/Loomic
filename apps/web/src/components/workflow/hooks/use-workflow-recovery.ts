import { sanitizeErrorMessage } from "@/lib/error-message";
import { fetchWorkflowCanvas } from "@/lib/server-api";
import { getAddonNode, getNodeDescriptor } from "@/providers/addon-nodes";
import { useEffect } from "react";
import type { WorkflowCanvasProps, WorkflowNode } from "../types";
import type { WorkflowGraph } from "./use-workflow-graph";

function hasPendingRun(node: WorkflowNode) {
  if (!node.type || !getNodeDescriptor(node.type)?.jobType) return false;
  const descriptor = getNodeDescriptor(node.type);
  const addon = getAddonNode(node.type);
  return (
    addon?.canvasExtension?.hasPendingRun?.(node) ??
    Boolean(
      descriptor?.pendingField &&
        (node.data as Record<string, unknown>)[descriptor.pendingField],
    )
  );
}

export function useWorkflowRecovery(
  { canvas, accessToken }: Pick<WorkflowCanvasProps, "canvas" | "accessToken">,
  { nodesRef, updateNodeData }: WorkflowGraph,
) {
  useEffect(() => {
    const unresolved = canvas.content.nodes.filter(
      (node) =>
        node.type &&
        getNodeDescriptor(node.type)?.jobType &&
        !node.data.jobId &&
        (["queued", "running"].includes(String(node.data.status)) ||
          hasPendingRun(node as WorkflowNode)),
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
          if (!current || current.data.jobId) continue;
          const descriptor = current.type
            ? getNodeDescriptor(current.type)
            : undefined;
          const pendingField = descriptor?.pendingField;
          const samePending = pendingField
            ? (current.data as Record<string, unknown>)[pendingField] ===
              (node.data as Record<string, unknown>)[pendingField]
            : ["queued", "running"].includes(String(current.data.status));
          if (
            !["queued", "running"].includes(String(current.data.status)) &&
            !samePending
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
            ...(result?.data.jobId && pendingField
              ? { [pendingField]: undefined }
              : {}),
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

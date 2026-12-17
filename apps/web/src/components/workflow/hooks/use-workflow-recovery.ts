import { sanitizeErrorMessage } from "@/lib/error-message";
import { fetchWorkflowCanvas } from "@/lib/server-api";
import { getAddonNode, getNodeDescriptor } from "@/providers/addon-nodes";
import { imageActionAdapters } from "@/providers/addons";
import { useEffect } from "react";
import type { WorkflowCanvasProps, WorkflowNode } from "../types";
import type { WorkflowGraph } from "./use-workflow-graph";

function hasPendingRun(node: WorkflowNode) {
  if (
    node.type === "image-generator" &&
    !node.data.imageAction &&
    node.data.mjRunKey
  )
    return true;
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

function hasRecoverableStatus(data: WorkflowNode["data"]) {
  return (
    data.status === "queued" ||
    data.status === "running" ||
    (data.status === "failed" &&
      (data.imageAction?.kind === "expand" ||
        data.imageAction?.kind === "decompose") &&
      Boolean(data.imageAction.requestId)) ||
    (data.status === "failed" &&
      data.imageAction?.kind === "upscale" &&
      (Boolean(data.imageAction.requestId) ||
        imageActionAdapters.some(
          ({ idempotencyField }) =>
            typeof data.imageAction?.[idempotencyField] === "string",
        )))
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
        (node.data.imageAction || getNodeDescriptor(node.type)?.jobType) &&
        !node.data.jobId &&
        (hasRecoverableStatus(node.data as WorkflowNode["data"]) ||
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
          if (
            node.data.imageAction?.requestId &&
            current.data.imageAction?.requestId !==
              node.data.imageAction.requestId
          )
            continue;
          if (
            node.data.imageAction?.kind === "upscale" &&
            (current.data.imageAction?.kind !== "upscale" ||
              current.data.imageAction.requestId !==
                node.data.imageAction.requestId ||
              imageActionAdapters.some(
                ({ idempotencyField }) =>
                  current.data.imageAction?.[idempotencyField] !==
                  node.data.imageAction?.[idempotencyField],
              ))
          )
            continue;
          const pendingField =
            current.type === "image-generator" &&
            !node.data.imageAction &&
            node.data.mjRunKey
              ? "mjRunKey"
              : descriptor?.pendingField;
          const samePending = pendingField
            ? (current.data as Record<string, unknown>)[pendingField] ===
              (node.data as Record<string, unknown>)[pendingField]
            : hasRecoverableStatus(current.data);
          if (
            current.data.mjRunKey !== node.data.mjRunKey ||
            (!hasRecoverableStatus(current.data) && !samePending)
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
            status: result?.data.jobId
              ? "queued"
              : result?.data.status === "failed"
                ? "failed"
                : "idle",
            error: result?.data.error,
            ...(result?.data.imageAction
              ? { imageAction: result.data.imageAction }
              : {}),
          });
        }
      } catch (error) {
        if (cancelled) return;
        for (const node of unresolved) {
          const current = nodesRef.current.find((item) => item.id === node.id);
          if (
            !current ||
            current.data.jobId ||
            current.data.mjRunKey !== node.data.mjRunKey
          )
            continue;
          updateNodeData(node.id, {
            error: sanitizeErrorMessage(error, "任务恢复暂时失败，正在重试。"),
          });
        }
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

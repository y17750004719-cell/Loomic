import { sanitizeErrorMessage } from "@/lib/error-message";
import { imageActionAdapters } from "@/providers/addons";
import { useCallback, useRef } from "react";
import type {
  WorkflowCanvasContextValue,
  WorkflowCanvasProps,
  WorkflowNodeData,
} from "../types";
import { actionLabels } from "../utils/image-action";
import type { WorkflowGraph } from "./use-workflow-graph";

type ActionRun = NonNullable<WorkflowNodeData["imageAction"]>;

export function useImageAction(
  { accessToken, canvas, refreshImageActions, syncRemote }: WorkflowCanvasProps,
  { nodesRef, updateNodeData }: WorkflowGraph,
  actions: WorkflowCanvasContextValue["actions"],
  appendImage: NonNullable<WorkflowCanvasContextValue["appendImage"]>,
  persistNow: () => Promise<void>,
) {
  const submitting = useRef(new Set<string>());
  return useCallback(
    async (action: ActionRun, retryId?: string) => {
      const lock = `${action.sourceNodeId}:${action.kind}`;
      const existing = nodesRef.current.find(
        ({ data }) =>
          data.imageAction?.sourceNodeId === action.sourceNodeId &&
          data.imageAction.kind === action.kind &&
          (data.status === "running" || data.status === "queued") &&
          Boolean(data.jobId),
      );
      if (submitting.current.has(lock) || existing) return;
      submitting.current.add(lock);
      let nodeId = retryId;
      const source = action.source ?? actions?.[action.kind];
      const adapter = imageActionAdapters.find(
        (item) => item.sourceType === source?.type,
      );
      let pending = action;
      try {
        if (!source || !adapter)
          throw new Error("图片工具来源不可用，请重新配置。");
        const prepared = await adapter.prepare(
          accessToken,
          action.kind,
          source,
        );
        const key = action[adapter.idempotencyField];
        const idempotencyKey =
          typeof key === "string" ? key : crypto.randomUUID();
        pending = {
          ...action,
          source,
          [adapter.idempotencyField]: idempotencyKey,
        };
        const patch: Partial<WorkflowNodeData> = {
          status: "queued",
          error: undefined,
          imageAction: pending,
        };
        if (nodeId) updateNodeData(nodeId, patch);
        else
          nodeId = appendImage(action.sourceNodeId, {
            ...patch,
            label: `${actionLabels[action.kind]}结果`,
          });
        await persistNow();
        const jobId = await prepared.submit({
          projectId: canvas.projectId,
          canvasId: canvas.id,
          nodeId,
          imageAssetId: action.imageAssetId,
          maskAssetId: action.maskAssetId,
          note: action.note,
          idempotencyKey,
        });
        updateNodeData(nodeId, { jobId, imageAction: pending });
        await persistNow().catch(() => undefined);
      } catch (error) {
        const bindingChanged =
          error &&
          typeof error === "object" &&
          "status" in error &&
          error.status === 409;
        if (bindingChanged) {
          void refreshImageActions?.();
          void syncRemote?.();
        }
        if (!nodeId) throw error;
        if (
          error &&
          typeof error === "object" &&
          "status" in error &&
          Number(error.status) < 500 &&
          adapter
        ) {
          const {
            [adapter.idempotencyField]: _idempotency,
            source: _source,
            ...rest
          } = pending;
          pending = rest as ActionRun;
        }
        updateNodeData(nodeId, {
          status: "failed",
          jobId: undefined,
          error: sanitizeErrorMessage(error, "图片工具提交失败，请重试。"),
          imageAction: pending,
        });
      } finally {
        submitting.current.delete(lock);
      }
    },
    [
      actions,
      accessToken,
      appendImage,
      canvas.id,
      canvas.projectId,
      nodesRef,
      persistNow,
      refreshImageActions,
      syncRemote,
      updateNodeData,
    ],
  );
}

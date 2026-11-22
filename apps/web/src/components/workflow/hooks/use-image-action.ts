import { sanitizeErrorMessage } from "@/lib/error-message";
import { requestWorkflow } from "@loomic/addon-runninghub/api";
import { useCallback, useRef } from "react";
import type {
  WorkflowCanvasContextValue,
  WorkflowCanvasProps,
  WorkflowNodeData,
} from "../types";
import {
  actionLabels,
  mappedActionInputs,
  readDefinitions,
} from "../utils/image-action";
import type { WorkflowGraph } from "./use-workflow-graph";

type ActionRun = NonNullable<WorkflowNodeData["imageAction"]>;

export function useImageAction(
  { accessToken, canvas }: WorkflowCanvasProps,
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
      let runKey = action.runKey ?? crypto.randomUUID();
      try {
        const source = actions?.[action.kind];
        const definition = (await readDefinitions(accessToken)).find(
          (item) =>
            source?.type === "runninghub" && item.id === source.definitionId,
        );
        const inputs = mappedActionInputs(
          action.kind,
          source,
          definition,
          action.imageAssetId,
          action.maskAssetId,
        );
        if (!definition) throw new Error("请先绑定图片工具来源。");
        const patch: Partial<WorkflowNodeData> = {
          status: "queued",
          error: undefined,
          imageAction: { ...action, runKey },
        };
        if (nodeId) updateNodeData(nodeId, patch);
        else
          nodeId = appendImage(action.sourceNodeId, {
            ...patch,
            label: `${actionLabels[action.kind]}结果`,
          });
        await persistNow();
        const { job } = await requestWorkflow<{ job: { id: string } }>(
          accessToken,
          "run",
          {
            project_id: canvas.projectId,
            canvas_id: canvas.id,
            node_id: nodeId,
            definitionId: definition.id,
            revision: definition.revision,
            image_action: action.kind,
            inputs,
            idempotency_key: runKey,
          },
        );
        updateNodeData(nodeId, {
          jobId: job.id,
          imageAction: { ...action, runKey },
        });
        await persistNow().catch(() => undefined);
      } catch (error) {
        if (!nodeId) throw error;
        if (
          error &&
          typeof error === "object" &&
          "status" in error &&
          Number(error.status) < 500
        )
          runKey = crypto.randomUUID();
        updateNodeData(nodeId, {
          status: "failed",
          jobId: undefined,
          error: sanitizeErrorMessage(error, "图片工具提交失败，请重试。"),
          imageAction: { ...action, runKey },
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
      updateNodeData,
    ],
  );
}

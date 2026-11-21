"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  type Definition,
  type Field,
  type Values,
  validateValues,
} from "../workflow.js";
import { requestWorkflow } from "./api.js";
import type {
  RunningHubCanvasHost,
  RunningHubCanvasNode,
  RunningHubCanvasState,
} from "./host.js";

export function useRunningHubCanvas(host: RunningHubCanvasHost) {
  const { accessToken } = host;
  const [catalog, setCatalog] = useState<{
    definitions: Definition[];
    enabled: boolean;
    configured?: boolean;
    error?: string;
  }>({ definitions: [], enabled: false });
  useEffect(() => {
    let current = true;
    const refresh = () =>
      requestWorkflow<typeof catalog>(accessToken, "definitions")
        .then((value) => {
          if (current && Array.isArray(value.definitions)) setCatalog(value);
        })
        .catch(() => {
          if (current)
            setCatalog((state) => ({
              ...state,
              error: "读取工作流失败，请检查服务连接。",
            }));
        });
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      current = false;
      window.removeEventListener("focus", refresh);
    };
  }, [accessToken]);
  const cancelWorkflow = useCallback(
    async (id: string, jobId?: string) => {
      if (!jobId) return;
      try {
        await host.cancelJob(jobId);
        host.updateNodeData(id, { error: "已请求取消，正在确认。" });
      } catch {
        host.updateNodeData(id, { error: "取消请求失败。" });
      }
    },
    [host],
  );
  return useMemo<RunningHubCanvasState>(
    () => ({
      workflows: catalog.definitions,
      workflowEnabled:
        !!catalog.configured && catalog.enabled && !catalog.error,
      toolsEnabled: catalog.enabled,
      workflowNotice:
        catalog.error ??
        (!catalog.enabled
          ? "供应商已停用"
          : !catalog.configured
            ? "请在设置 → 供应商 → RunningHub 配置连接。"
            : !catalog.definitions.some((definition) => !definition.archived)
              ? "请先在供应商设置中导入工作流或 AI 应用。"
              : undefined),
      workflowSourceLabel: (id: string) =>
        host.nodesRef.current.find((node) => node.id === id)?.data.label ??
        "上游素材",
      setWorkflowSlots: (id: string, retained: Set<string>) =>
        host.setEdges((edges) =>
          edges.filter(
            (edge) =>
              edge.target !== id || retained.has(edge.targetHandle ?? ""),
          ),
        ),
      cancelWorkflow,
    }),
    [catalog, host.nodesRef, host.setEdges, cancelWorkflow],
  );
}

type RunningHubRunContext = Pick<
  RunningHubCanvasHost,
  | "accessToken"
  | "canvas"
  | "nodesRef"
  | "edgesRef"
  | "updateNodeData"
  | "persistNow"
  | "sanitizeErrorMessage"
  | "resolveIncomingValues"
>;

export async function runRunningHubNode(rawHost: unknown, rawNode: unknown) {
  const host = rawHost as RunningHubRunContext;
  const node = rawNode as RunningHubCanvasNode;
  if (
    node.data.jobId ||
    node.data.status === "running" ||
    node.data.status === "queued"
  )
    return;
  try {
    const inputs = {
      ...node.data.inputs,
      ...host.resolveIncomingValues(node.id),
    };
    validateValues(node.data.workflowFields ?? [], inputs);
    const key = node.data.runKey ?? crypto.randomUUID();
    host.updateNodeData(node.id, {
      status: "queued",
      runKey: key,
      error: undefined,
    });
    await host.persistNow();
    const { job } = await requestWorkflow<{ job: { id: string } }>(
      host.accessToken,
      "run",
      {
        definitionId: node.data.definitionId,
        revision: node.data.revision,
        node_id: node.id,
        canvas_id: host.canvas.id,
        project_id: host.canvas.projectId,
        inputs,
        idempotency_key: key,
      },
    );
    host.updateNodeData(node.id, {
      jobId: job.id,
      status: "queued",
      runKey: undefined,
    });
    await host.persistNow().catch(() => undefined);
  } catch (error) {
    host.updateNodeData(node.id, {
      status: "failed",
      ...(error instanceof Error &&
      "status" in error &&
      Number(error.status) < 500
        ? { runKey: undefined }
        : {}),
      error: host.sanitizeErrorMessage(error, "创建任务失败。"),
    });
  }
}

type RunningHubJob = {
  id: string;
  job_type: string;
  status: string;
  result?: { outputs?: RunningHubOutputRecord[]; notice?: string } | null;
  completed_at?: string | null;
  created_at: string;
  error_message?: string | null;
};
type RunningHubOutputRecord = {
  id?: unknown;
  asset_id?: unknown;
  width?: unknown;
  height?: unknown;
  mime_type?: unknown;
  duration_seconds?: unknown;
  unsupported?: unknown;
  outputType?: unknown;
};

type RunningHubPollContext = Pick<
  RunningHubCanvasHost,
  "nodesRef" | "updateNodeData"
>;

export function preferredRunningHubOutput<T extends { mimeType: string }>(
  outputs: readonly T[],
) {
  return (
    outputs.find((output) => output.mimeType.startsWith("image/")) ?? outputs[0]
  );
}

export async function settleRunningHubJob(
  rawHost: unknown,
  nodeId: string,
  rawJob: unknown,
): Promise<boolean> {
  const host = rawHost as RunningHubPollContext;
  const job = rawJob as RunningHubJob;
  if (job.job_type !== "workflow_run") return false;
  const current = host.nodesRef.current.find((node) => node.id === nodeId);
  if (!current || current.data.jobId !== job.id) return true;
  const outputs = [...(current.data.outputs ?? [])];
  const records = Array.isArray(job.result?.outputs) ? job.result.outputs : [];
  for (const record of records) {
    if (
      typeof record.id !== "string" ||
      typeof record.asset_id !== "string" ||
      typeof record.width !== "number" ||
      typeof record.height !== "number" ||
      typeof record.mime_type !== "string" ||
      outputs.some((output) => output.id === record.id)
    )
      continue;
    outputs.push({
      id: record.id,
      assetId: record.asset_id,
      width: record.width,
      ...(typeof record.duration_seconds === "number"
        ? { durationSeconds: record.duration_seconds }
        : {}),
      height: record.height,
      mimeType: record.mime_type,
      createdAt: job.completed_at ?? job.created_at,
      jobId: job.id,
    });
  }
  const terminal = ["succeeded", "canceled", "dead_letter"].includes(
    job.status,
  );
  const fresh = outputs.filter((output) => output.jobId === job.id);
  const unsupported = records
    .filter((record) => record.unsupported)
    .map((record) => record.outputType)
    .filter((value): value is string => typeof value === "string");
  host.updateNodeData(nodeId, {
    outputs,
    currentOutputId: fresh.some(
      (output) => output.id === current.data.currentOutputId,
    )
      ? current.data.currentOutputId
      : job.status === "succeeded"
        ? (preferredRunningHubOutput(fresh)?.id ?? current.data.currentOutputId)
        : current.data.currentOutputId,
    resultNotice:
      [
        job.result?.notice,
        unsupported.length
          ? `不支持的结果格式：${unsupported.join("、")}`
          : undefined,
      ]
        .filter(Boolean)
        .join(" ") || undefined,
    runKey: undefined,
    jobId: terminal ? undefined : job.id,
    status: terminal
      ? job.status === "succeeded"
        ? "succeeded"
        : "failed"
      : job.status === "queued"
        ? "queued"
        : "running",
    error:
      job.error_message ??
      (job.status === "canceled" ? "任务已取消。" : undefined),
  });
  return true;
}

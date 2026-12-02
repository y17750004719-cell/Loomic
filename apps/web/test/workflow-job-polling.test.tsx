import { useJobPolling } from "@/components/workflow/hooks/use-job-polling";
import type { WorkflowGraph } from "@/components/workflow/hooks/use-workflow-graph";
import type { WorkflowNode } from "@/components/workflow/types";
import * as api from "@/lib/server-api";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

it("keeps a recovered image action polling through a retry and applies its result once", async () => {
  vi.useFakeTimers();
  const job = {
    id: "job",
    job_type: "workflow_run",
    status: "failed",
    attempt_count: 1,
    max_attempts: 3,
    error_message: "retryable",
  };
  const fetchJob = vi
    .spyOn(api, "fetchJob")
    .mockResolvedValueOnce({ job } as never)
    .mockResolvedValue({
      job: {
        ...job,
        status: "succeeded",
        result: {
          outputs: [
            {
              asset_id: "result",
              mime_type: "image/png",
              width: 40,
              height: 30,
            },
          ],
        },
      },
    } as never);
  const node: WorkflowNode = {
    id: "result-node",
    type: "image-input",
    position: { x: 0, y: 0 },
    data: {
      label: "结果",
      jobId: "job",
      status: "queued",
      imageAction: {
        kind: "erase",
        sourceNodeId: "original",
        imageAssetId: "asset",
        runKey: "legacy",
      },
    },
  };
  const updateNodeData = vi.fn((_id, patch) => Object.assign(node.data, patch));
  const graph = {
    nodes: [node],
    nodesRef: { current: [node] },
    updateNodeData,
  } as unknown as WorkflowGraph;
  const hook = renderHook(() => useJobPolling("token", graph, {}));
  try {
    await act(async () => {});
    expect(node.data).toMatchObject({
      jobId: "job",
      status: "queued",
      imageAction: { runKey: "legacy" },
    });
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(node.data).toMatchObject({
      jobId: undefined,
      status: "succeeded",
      assetId: "result",
      originJobId: "job",
      aspectRatio: "40:30",
    });
    expect(node.data.imageAction).not.toHaveProperty("runKey");
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(fetchJob).toHaveBeenCalledTimes(2);
    expect(
      updateNodeData.mock.calls.filter(
        ([, patch]) => patch.assetId === "result",
      ),
    ).toHaveLength(1);
  } finally {
    hook.unmount();
    fetchJob.mockRestore();
    vi.useRealTimers();
  }
});

it.each(["succeeded", "failed"] as const)(
  "settles a model expand job when %s and clears the receipt",
  async (status) => {
    const node: WorkflowNode = {
      id: "expand-result",
      type: "image-input",
      position: { x: 400, y: 0 },
      data: {
        label: "扩图结果",
        jobId: "job",
        status: "queued",
        aspectRatio: "1400:900",
        imageAction: {
          kind: "expand",
          sourceNodeId: "source",
          imageAssetId: "original",
          expand: { left: 100, top: 0, right: 0, bottom: 0 },
          source: { type: "model", modelId: "fixture" },
          requestId: "request",
        },
      },
    };
    const fetchJob = vi.spyOn(api, "fetchJob").mockResolvedValue({
      job: {
        id: "job",
        job_type: "image_generation",
        status,
        attempt_count: 3,
        max_attempts: 3,
        result:
          status === "succeeded"
            ? { asset_id: "expanded", width: 1536, height: 1024 }
            : undefined,
        error_message: status === "failed" ? "扩图失败" : undefined,
      },
    } as never);
    const graph = {
      nodes: [node],
      nodesRef: { current: [node] },
      updateNodeData: (_id: string, patch: object) =>
        Object.assign(node.data, patch),
    } as unknown as WorkflowGraph;
    const hook = renderHook(() => useJobPolling("token", graph, {}));
    try {
      await act(async () => {});
      expect(node.data).toMatchObject({
        jobId: undefined,
        status,
        imageAction: { kind: "expand", imageAssetId: "original" },
      });
      expect(node.data.imageAction).not.toHaveProperty("requestId");
      expect(node.data.imageAction).not.toHaveProperty("source");
      expect(node.data).toMatchObject(
        status === "succeeded"
          ? {
              originJobId: "job",
              aspectRatio: "1536:1024",
              assetId: "expanded",
            }
          : { aspectRatio: "1400:900", error: "扩图失败" },
      );
    } finally {
      hook.unmount();
      fetchJob.mockRestore();
    }
  },
);

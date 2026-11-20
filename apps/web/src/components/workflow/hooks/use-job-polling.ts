import { sanitizeErrorMessage } from "@/lib/error-message";
import { fetchJob } from "@/lib/server-api";
import {
  getAddonNodeByJobType,
  getNodeDescriptor,
} from "@/providers/addon-nodes";
import type { BackgroundJob } from "@loomic/shared";
import { useCallback, useEffect, useRef } from "react";
import type { WorkflowOutput } from "../types";
import type { WorkflowGraph } from "./use-workflow-graph";
import type { LoadOutputMedia } from "./use-workflow-media";

export function useJobPolling(
  accessToken: string,
  graph: WorkflowGraph,
  loadOutputMedia: LoadOutputMedia,
  addonHost: unknown,
) {
  const { nodes, nodesRef, updateNodeData } = graph;
  const pollingJobsRef = useRef(new Set<string>());
  const addonHostRef = useRef(addonHost);
  addonHostRef.current = addonHost;
  const settleJob = useCallback(
    async (nodeId: string, job: BackgroundJob) => {
      const addon = getAddonNodeByJobType(job.job_type);
      if (
        addon?.canvasExtension?.settleJob &&
        (await addon.canvasExtension.settleJob(
          addonHostRef.current as never,
          nodeId,
          job,
        ))
      )
        return;
      if (job.status === "succeeded") {
        const result = job.result;
        const assetId = result?.asset_id;
        const width = result?.width;
        const height = result?.height;
        const mimeType = result?.mime_type;
        if (
          typeof assetId !== "string" ||
          typeof width !== "number" ||
          typeof height !== "number" ||
          typeof mimeType !== "string"
        ) {
          updateNodeData(nodeId, {
            status: "failed",
            jobId: undefined,
            error: "任务已完成，但没有返回可用素材。",
          });
          return;
        }
        const media = await loadOutputMedia(assetId, mimeType);
        const current = nodesRef.current.find((node) => node.id === nodeId);
        const outputs = current?.data.outputs ?? [];
        const existing = outputs.find((output) => output.jobId === job.id);
        if (!existing) {
          const output: WorkflowOutput = {
            id: crypto.randomUUID(),
            jobId: job.id,
            assetId,
            ...(typeof job.payload?.model === "string"
              ? { sourceModel: job.payload?.model }
              : {}),
            ...(job.payload?.provider_options &&
            typeof job.payload?.provider_options === "object"
              ? {
                  providerOptions: job.payload?.provider_options as Record<
                    string,
                    unknown
                  >,
                }
              : {}),
            ...media,
            ...(result?.provider_metadata &&
            typeof result.provider_metadata === "object"
              ? {
                  providerMetadata: result.provider_metadata as Record<
                    string,
                    unknown
                  >,
                }
              : {}),
            ...(typeof result?.duration_seconds === "number"
              ? { durationSeconds: result.duration_seconds }
              : {}),
            width,
            height,
            mimeType,
            createdAt: job.completed_at ?? new Date().toISOString(),
          };
          const nextOutputs = [...outputs, output];
          updateNodeData(nodeId, {
            outputs: nextOutputs,
            currentOutputId: output.id,
            status: "succeeded",
            jobId: undefined,
            error: undefined,
          });
        } else {
          updateNodeData(nodeId, {
            currentOutputId: existing.id,
            status: "succeeded",
            jobId: undefined,
            error: undefined,
          });
        }
        return;
      }
      if (
        (job.status === "failed" &&
          (job.job_type === "image_generation" ||
            job.attempt_count >= job.max_attempts)) ||
        job.status === "dead_letter" ||
        job.status === "canceled"
      ) {
        updateNodeData(nodeId, {
          status: "failed",
          jobId: undefined,
          error: sanitizeErrorMessage(job.error_message, "生成失败，请重试。"),
        });
        return;
      }
      updateNodeData(nodeId, {
        status:
          job.status === "queued" || job.status === "failed"
            ? "queued"
            : "running",
        error: undefined,
      });
    },
    [loadOutputMedia, updateNodeData, nodesRef],
  );

  const pendingJobKey = nodes
    .filter(
      (node) =>
        node.type && getNodeDescriptor(node.type)?.jobType && node.data.jobId,
    )
    .map((node) => node.data.jobId)
    .join("|");

  useEffect(() => {
    if (!pendingJobKey) return;
    const poll = async () => {
      for (const node of nodesRef.current) {
        const jobId =
          node.type && getNodeDescriptor(node.type)?.jobType
            ? node.data.jobId
            : undefined;
        if (!jobId || pollingJobsRef.current.has(jobId)) continue;
        pollingJobsRef.current.add(jobId);
        try {
          const { job } = await fetchJob(accessToken, jobId);
          await settleJob(node.id, job);
        } catch (error) {
          updateNodeData(node.id, {
            error: sanitizeErrorMessage(
              error,
              "暂时无法获取生成结果，正在重试。",
            ),
          });
          // Keep the job ID so transient network errors can recover on the next poll.
        } finally {
          pollingJobsRef.current.delete(jobId);
        }
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => window.clearInterval(timer);
  }, [accessToken, pendingJobKey, settleJob, updateNodeData, nodesRef]);
}

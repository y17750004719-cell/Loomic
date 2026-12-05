import type { WorkflowCanvasContent } from "@loomic/shared";
import type { BackgroundJobType } from "@loomic/shared";
import {
  getNodeDescriptors,
  imageActionDescriptors,
} from "../../addons/registry.js";
import type { LocalClient } from "../../database/user.js";

export async function recoverWorkflowJobs(
  client: LocalClient,
  canvasId: string,
  content: WorkflowCanvasContent,
) {
  const descriptors = getNodeDescriptors();
  const unresolved = content.nodes.filter((node) => {
    const descriptor = descriptors.find((item) => item.type === node.type);
    const data = node.data as Record<string, unknown>;
    return (
      (data.imageAction || descriptor?.jobType) &&
      !data.jobId &&
      (["queued", "running"].includes(String(data.status)) ||
        (data.status === "failed" &&
          ["expand", "decompose"].includes(
            node.data.imageAction?.kind ?? "",
          )) ||
        Boolean(descriptor?.pendingField && data[descriptor.pendingField]))
    );
  });
  if (!unresolved.length) return;
  await client.database.ready();
  // A tab can close after enqueueing but before saving the job ID; fetch only the latest ID per unresolved node.
  const latestJob = client.database.sqlite.prepare(`
    SELECT id FROM background_jobs
    WHERE canvas_id = ? AND json_extract(data, '$.payload.node_id') = ? AND job_type = ?
      AND (? IS NULL OR json_extract(data,'$.idempotency_key') = ?)
      AND coalesce(deleted_at, '') = ''
    ORDER BY created_at DESC, rowid DESC LIMIT 1
  `);
  for (const node of unresolved) {
    const descriptor = descriptors.find((item) => item.type === node.type);
    const action = node.data.imageAction;
    const actionDescriptor =
      action &&
      imageActionDescriptors.find((item) =>
        action.source
          ? item.sourceType === action.source.type
          : typeof action[item.idempotencyField] === "string",
      );
    const modelRequest =
      (action?.kind === "expand" || action?.kind === "decompose") &&
      action.requestId;
    const jobType = modelRequest
      ? "image_generation"
      : action
        ? actionDescriptor?.jobType
        : descriptor?.jobType;
    if (!jobType) continue;
    const data = node.data as Record<string, unknown>;
    const idempotencyKey = modelRequest
      ? `${action?.kind}:${modelRequest}`
      : action && actionDescriptor
        ? action[actionDescriptor.idempotencyField]
        : descriptor?.idempotencyField
          ? data[descriptor.idempotencyField]
          : null;
    if (action && typeof idempotencyKey !== "string") continue;
    const latest = latestJob.get(
      canvasId,
      node.id,
      jobType as BackgroundJobType,
      idempotencyKey ?? null,
      idempotencyKey ?? null,
    ) as { id: string } | undefined;
    const outputs = node.data.outputs as { jobId: string }[] | undefined;
    if (latest && !outputs?.some((output) => output.jobId === latest.id))
      node.data.jobId = latest.id;
    else if (action?.kind === "expand" || action?.kind === "decompose") {
      if (!latest) {
        action.source = undefined;
        action.requestId = undefined;
        for (const { idempotencyField } of imageActionDescriptors)
          action[idempotencyField] = undefined;
      }
      if (node.data.status !== "failed") {
        node.data.status = "failed";
        node.data.error =
          action.kind === "expand"
            ? "扩图任务未能恢复，请重试。"
            : "拆图层任务未能恢复，请重试。";
      }
    } else if (node.data.status !== "failed") node.data.status = "idle";
  }
}

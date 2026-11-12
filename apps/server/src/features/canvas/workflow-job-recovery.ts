import type { WorkflowCanvasContent } from "@loomic/shared";
import type { LocalClient } from "../../database/user.js";

export async function recoverWorkflowJobs(
  client: LocalClient,
  canvasId: string,
  content: WorkflowCanvasContent,
) {
  const unresolved = content.nodes.filter(
    (node) =>
      (node.type === "image-generator" || node.type === "video-generator") &&
      !node.data.jobId &&
      ["queued", "running"].includes(String(node.data.status)),
  );
  if (!unresolved.length) return;
  await client.database.ready();
  // A tab can close after enqueueing but before saving the job ID; fetch only the latest ID per unresolved node.
  const latestJob = client.database.sqlite.prepare(`
    SELECT id FROM background_jobs
    WHERE canvas_id = ? AND json_extract(data, '$.payload.node_id') = ? AND job_type = ?
      AND coalesce(deleted_at, '') = ''
    ORDER BY created_at DESC, rowid DESC LIMIT 1
  `);
  for (const node of unresolved) {
    const latest = latestJob.get(
      canvasId,
      node.id,
      node.type === "video-generator" ? "video_generation" : "image_generation",
    ) as { id: string } | undefined;
    const outputs = node.data.outputs as { jobId: string }[] | undefined;
    if (latest && !outputs?.some((output) => output.jobId === latest.id))
      node.data.jobId = latest.id;
    else node.data.status = "idle";
  }
}

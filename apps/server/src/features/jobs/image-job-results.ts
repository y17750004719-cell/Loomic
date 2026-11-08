import { type ContentBlock, imageArtifactSchema } from "@loomic/shared";

export function reconcileImageJobBlocks(
  blocks: ContentBlock[] | null,
  jobs: Map<string, Record<string, unknown>>,
): ContentBlock[] | null {
  if (!blocks) return null;
  return blocks.map((block) => {
    if (block.type !== "tool" || typeof block.output?.jobId !== "string")
      return block;
    const job = jobs.get(block.output.jobId);
    if (!job) return block;

    const output = { ...block.output, jobStatus: job.status };
    if (job.status === "succeeded") {
      const result =
        typeof job.result === "object" && job.result !== null
          ? (job.result as Record<string, unknown>)
          : {};
      const artifact = imageArtifactSchema.safeParse({
        type: "image",
        jobId: block.output.jobId,
        assetId: result.asset_id,
        url: result.signed_url,
        mimeType: result.mime_type,
        width: result.width,
        height: result.height,
        canvasElementId: result.canvas_element_id,
        title: block.artifacts?.find((item) => item.type === "image")?.title,
      });
      return {
        ...block,
        ...(artifact.success ? { artifacts: [artifact.data] } : {}),
        status: "completed",
        output: {
          ...output,
          error: undefined,
          errorCode: undefined,
          success: true,
          summary: "生成完成",
          jobPending: false,
          ...(typeof result.canvas_element_id === "string"
            ? { canvasElementId: result.canvas_element_id }
            : {}),
          ...(typeof result.asset_id === "string"
            ? { assetId: result.asset_id }
            : {}),
          ...(typeof result.signed_url === "string"
            ? { imageUrl: result.signed_url }
            : {}),
          ...(typeof result.mime_type === "string"
            ? { mimeType: result.mime_type }
            : {}),
          ...(typeof result.width === "number" ? { width: result.width } : {}),
          ...(typeof result.height === "number"
            ? { height: result.height }
            : {}),
        },
        outputSummary: "生成完成",
      };
    }

    if (["failed", "dead_letter", "canceled"].includes(String(job.status))) {
      const error =
        typeof job.error_message === "string"
          ? job.error_message
          : job.status === "canceled"
            ? "生成任务已取消。"
            : "生成失败，请重试。";
      return {
        ...block,
        status: "completed",
        output: {
          ...output,
          error,
          errorCode: job.error_code,
          success: false,
          jobPending: false,
        },
        outputSummary: `生成失败：${error}`,
      };
    }

    return {
      ...block,
      status: "completed",
      output: {
        ...output,
        error: undefined,
        errorCode: undefined,
        success: undefined,
        jobPending: true,
      },
      outputSummary: "后台仍在生成，正在同步结果...",
    };
  });
}

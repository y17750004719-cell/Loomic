import type { WorkflowNodeData } from "../types";

export function getWorkflowNodeBlockingState(
  data: Pick<WorkflowNodeData, "status" | "uploading">,
  pendingConnection = false,
) {
  const loading = data.status === "queued" || data.status === "running";
  const uploading = data.uploading === true;
  return {
    loading,
    uploading,
    pendingConnection,
    blocked: loading || uploading || pendingConnection,
  };
}

import type { LocalClient } from "../../database/admin.js";
import { createTrashService } from "../cleanup/trash-service.js";

/** Manual maintenance uses the same reference checks and grace period as scheduled cleanup. */
export async function cleanupOrphanedCanvasFiles(
  admin: LocalClient,
  _localStorageRoot?: string,
): Promise<{ markedForDeletion: number; deleted: number }> {
  const result = await createTrashService(admin).cleanup();
  return {
    markedForDeletion: result.markedForDeletion,
    deleted: result.deleted,
  };
}

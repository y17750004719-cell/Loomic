import { type ViewerResponse, viewerResponseSchema } from "@loomic/shared";

import type { AdminSupabaseClient } from "../../supabase/admin.js";
import type { AuthenticatedUser } from "../../supabase/user.js";

export type ViewerService = {
  ensureViewer(user: AuthenticatedUser): Promise<ViewerResponse>;
};

export class BootstrapError extends Error {
  readonly code = "bootstrap_failed";
  readonly statusCode = 500;

  constructor() {
    super(
      "Unable to prepare local workspace. Apply the local-mode database migration first.",
    );
  }
}

export function createViewerService(options: {
  getAdminClient: () => AdminSupabaseClient;
}): ViewerService {
  return {
    async ensureViewer() {
      const { data, error } = await options
        .getAdminClient()
        .rpc("bootstrap_local_viewer");
      if (error) throw new BootstrapError();
      return viewerResponseSchema.parse(data);
    },
  };
}

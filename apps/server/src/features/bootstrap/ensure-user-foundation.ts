import { type ViewerResponse, viewerResponseSchema } from "@loomic/shared";

import type { LocalClient } from "../../database/admin.js";
import type { AuthenticatedUser } from "../../database/user.js";
import { seedSystemSkills } from "./seed-system-skills.js";

export type ViewerService = {
  ensureViewer(user: AuthenticatedUser): Promise<ViewerResponse>;
};

export class BootstrapError extends Error {
  readonly code = "bootstrap_failed";
  readonly statusCode = 500;

  constructor() {
    super(
      "Unable to prepare local workspace. Check the local data directory and permissions.",
    );
  }
}

export function createViewerService(options: {
  getAdminClient: () => LocalClient;
  skillsRoot?: string | undefined;
}): ViewerService {
  let seeding: Promise<void> | undefined;
  return {
    async ensureViewer() {
      const { data, error } = await options
        .getAdminClient()
        .operation("bootstrap_local_viewer");
      if (error) throw new BootstrapError();
      if (options.skillsRoot) {
        seeding ??= seedSystemSkills(
          options.getAdminClient().database,
          options.skillsRoot,
        ).catch((error) => {
          seeding = undefined;
          throw error;
        });
        await seeding;
      }
      return viewerResponseSchema.parse(data);
    },
  };
}

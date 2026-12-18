import { afterEach, expect, it, vi } from "vitest";
import type { LocalClient } from "../../../../apps/server/src/database/admin.js";
import type { AuthenticatedUser } from "../../../../apps/server/src/database/user.js";
import {
  BootstrapError,
  createViewerService,
} from "../../../../apps/server/src/features/bootstrap/ensure-user-foundation.js";
import { structuredLogger } from "../../../../apps/server/src/utils/structured-logger.js";

afterEach(() => vi.restoreAllMocks());

it("retains and logs the original bootstrap failure for migration diagnostics", async () => {
  const error = {
    message: "Legacy JSON data requires migration. Run pnpm migrate:sqlite.",
    code: "migration_required",
  };
  const log = vi.spyOn(structuredLogger, "error").mockImplementation(() => {});
  const service = createViewerService({
    getAdminClient: () =>
      ({
        operation: async () => ({ data: null, error }),
      }) as unknown as LocalClient,
  });
  const failure = await service
    .ensureViewer({} as AuthenticatedUser)
    .catch((cause: unknown) => cause);
  expect(failure).toBeInstanceOf(BootstrapError);
  expect(failure).toMatchObject({ code: "bootstrap_failed", cause: error });
  expect(log).toHaveBeenCalledWith("viewer_bootstrap_failed", { error });
});

import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser } from "../../database/user.js";
import { createSettingsService } from "./settings-service.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "user@example.test",
  accessToken: "token",
  userMetadata: {},
};

describe("settings service", () => {
  it("reads the configured default model and image action settings", async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: {
        default_model: "custom:configured",
        image_actions: {},
      },
      error: null,
    });
    const service = createSettingsService({
      createUserClient: () =>
        ({
          from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
        }) as never,
    });

    await expect(
      service.getWorkspaceSettings(user, "workspace-1"),
    ).resolves.toEqual({
      defaultModel: "custom:configured",
      imageActions: {},
    });
  });

  it("surfaces update failures with a stable service error", async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: { default_model: "model-0", image_actions: {} },
        error: null,
      }),
      single: vi
        .fn()
        .mockResolvedValue({ error: { message: "database unavailable" } }),
    };
    const service = createSettingsService({
      createUserClient: () => ({ from: () => query }) as never,
    });

    await expect(
      service.updateWorkspaceSettings(user, "workspace-1", {
        defaultModel: "model-1",
      }),
    ).rejects.toMatchObject({
      code: "settings_update_failed",
      statusCode: 500,
    });
  });
});

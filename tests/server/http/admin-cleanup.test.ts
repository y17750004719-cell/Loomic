import { afterEach, describe, expect, it, vi } from "vitest";
import { createFastifyFixture } from "../helpers/fastify-fixture.js";

import { createLocalRequestAuthenticator } from "../../../apps/server/src/database/user.js";
import { registerAdminCleanupRoutes } from "../../../apps/server/src/http/admin-cleanup.js";

const cleanup = vi.hoisted(() => vi.fn());
vi.mock(
  "../../../apps/server/src/features/canvas/canvas-file-cleanup.js",
  () => ({
    cleanupOrphanedCanvasFiles: cleanup,
  }),
);

const fastify = createFastifyFixture();
afterEach(async () => {
  await fastify.close();
  vi.resetAllMocks();
});

function setup(
  overrides: Partial<Parameters<typeof registerAdminCleanupRoutes>[1]> = {},
) {
  const app = fastify.open();
  const admin = {};
  const getAdminClient = vi.fn(() => admin as never);
  registerAdminCleanupRoutes(app, {
    auth: createLocalRequestAuthenticator(),
    adminToken: "maintenance-secret",
    getAdminClient,
    localStorageRoot: "/tmp/test-storage",
    ...overrides,
  });
  return { app, admin, getAdminClient };
}

describe("manual storage cleanup", () => {
  it("fails closed when no maintenance token is configured", async () => {
    const { app, getAdminClient } = setup({ adminToken: "" });
    const response = await app.inject({
      method: "POST",
      url: "/api/admin/cleanup-storage",
    });
    expect(response.statusCode).toBe(503);
    expect(getAdminClient).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated requests even with the admin token", async () => {
    const { app } = setup({ auth: { authenticate: async () => null } });
    const response = await app.inject({
      method: "POST",
      url: "/api/admin/cleanup-storage",
      headers: { "x-loomic-admin-token": "maintenance-secret" },
    });
    expect(response.statusCode).toBe(401);
    expect(cleanup).not.toHaveBeenCalled();
  });

  it.each([undefined, "local", "wrong", "maintenance-secrex"])(
    "rejects local users with an absent or incorrect admin token (%s)",
    async (token) => {
      const { app, getAdminClient } = setup();
      const response = await app.inject({
        method: "POST",
        url: "/api/admin/cleanup-storage",
        headers: {
          authorization: "Bearer local",
          ...(token ? { "x-loomic-admin-token": token } : {}),
        },
      });
      expect(response.statusCode).toBe(403);
      expect(getAdminClient).not.toHaveBeenCalled();
      expect(cleanup).not.toHaveBeenCalled();
    },
  );

  it("reports retention-delayed cleanup without treating it as a failure", async () => {
    cleanup.mockResolvedValueOnce({ markedForDeletion: 3, deleted: 2 });
    const { app, admin } = setup();
    const response = await app.inject({
      method: "POST",
      url: "/api/admin/cleanup-storage",
      headers: { "x-loomic-admin-token": "maintenance-secret" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      success: true,
      markedForDeletion: 3,
      deleted: 2,
      pending: 1,
      failed: 0,
      duration: expect.any(Number),
    });
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(admin, "/tmp/test-storage");
  });

  it("does not disclose database or storage errors", async () => {
    cleanup.mockRejectedValueOnce(new Error("private database details"));
    const { app } = setup();
    const response = await app.inject({
      method: "POST",
      url: "/api/admin/cleanup-storage",
      headers: { "x-loomic-admin-token": "maintenance-secret" },
    });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      success: false,
      message: "Storage cleanup failed.",
    });
  });
});

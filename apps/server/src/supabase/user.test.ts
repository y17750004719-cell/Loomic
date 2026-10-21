import { LOCAL_USER_ID } from "@loomic/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.createClient }));

import {
  createLocalRequestAuthenticator,
  createUserSupabaseClientFactory,
} from "./user.js";

describe("local viewer", () => {
  beforeEach(() => mocks.createClient.mockReset());

  it.each([undefined, "Bearer stale-session", "Basic ignored"])(
    "returns the fixed user with authorization %s without contacting Auth",
    async (authorization) => {
      const auth = createLocalRequestAuthenticator();
      expect(
        await auth.authenticate({ headers: { authorization } }),
      ).toMatchObject({
        id: LOCAL_USER_ID,
        email: "local@loomic.app",
        accessToken: "local",
      });
      expect(mocks.createClient).not.toHaveBeenCalled();
    },
  );

  it("requires server-only database credentials and reuses the local client", () => {
    expect(() => createUserSupabaseClientFactory({})("local")).toThrow(
      "SUPABASE_SERVICE_ROLE_KEY",
    );
    const client = {};
    mocks.createClient.mockReturnValue(client);
    const factory = createUserSupabaseClientFactory({
      supabaseUrl: "http://127.0.0.1:54321",
      supabaseServiceRoleKey: "server-key",
    });
    expect(factory("local")).toBe(client);
    expect(factory("stale-session")).toBe(client);
    expect(mocks.createClient).toHaveBeenCalledExactlyOnceWith(
      "http://127.0.0.1:54321",
      "server-key",
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
  });
});

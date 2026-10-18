import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: mocks.createClient,
}));

import {
  createSupabaseRequestAuthenticator,
  createUserSupabaseClientFactory,
} from "./user.js";

describe("Supabase request authentication", () => {
  beforeEach(() => {
    mocks.createClient.mockReset();
    mocks.getUser.mockReset();
    mocks.createClient.mockReturnValue({ auth: { getUser: mocks.getUser } });
  });

  it("rejects malformed bearer headers and missing client configuration", async () => {
    const authenticator = createSupabaseRequestAuthenticator({
      supabaseAnonKey: "anon",
      supabaseUrl: "https://example.supabase.co",
    });
    await expect(
      authenticator.authenticate({ headers: {} } as never),
    ).resolves.toBeNull();
    await expect(
      authenticator.authenticate({
        headers: { authorization: "Basic token" },
      } as never),
    ).resolves.toBeNull();
    expect(() =>
      createUserSupabaseClientFactory({ supabaseAnonKey: "anon" })("token"),
    ).toThrow("SUPABASE_URL and SUPABASE_ANON_KEY");
    expect(() =>
      createUserSupabaseClientFactory({
        supabaseUrl: "https://example.supabase.co",
      })("token"),
    ).toThrow("SUPABASE_URL and SUPABASE_ANON_KEY");
  });

  it("authenticates through Supabase and caches the token result", async () => {
    mocks.getUser.mockResolvedValue({
      data: {
        user: {
          email: "maker@example.com",
          id: "user-remote",
          user_metadata: { plan: "pro" },
        },
      },
      error: null,
    });
    const authenticator = createSupabaseRequestAuthenticator({
      supabaseAnonKey: "anon",
      supabaseUrl: "https://example.supabase.co",
    });

    const request = {
      headers: { authorization: "Bearer remote-token" },
    } as never;
    await expect(authenticator.authenticate(request)).resolves.toEqual({
      accessToken: "remote-token",
      email: "maker@example.com",
      id: "user-remote",
      userMetadata: { plan: "pro" },
    });
    await expect(authenticator.authenticate(request)).resolves.toMatchObject({
      id: "user-remote",
    });
    expect(mocks.getUser).toHaveBeenCalledOnce();
  });

  it("returns null for remote auth failures and invalid local JWTs", async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: null },
      error: new Error("bad token"),
    });
    const remote = createSupabaseRequestAuthenticator({
      supabaseAnonKey: "anon",
      supabaseUrl: "https://example.supabase.co",
    });
    await expect(
      remote.authenticate({
        headers: { authorization: "Bearer remote-failure" },
      } as never),
    ).resolves.toBeNull();

    const local = createSupabaseRequestAuthenticator({
      supabaseJwtSecret: "not-a-valid-jwt-secret",
    });
    await expect(
      local.authenticate({
        headers: { authorization: "Bearer invalid-jwt" },
      } as never),
    ).resolves.toBeNull();
  });
});

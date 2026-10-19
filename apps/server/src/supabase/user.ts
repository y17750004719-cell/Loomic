import { type SupabaseClient, createClient } from "@supabase/supabase-js";
import type { FastifyRequest } from "fastify";

import {
  type Database,
  LOCAL_USER_EMAIL,
  LOCAL_USER_ID,
  LOCAL_USER_NAME,
} from "@loomic/shared";

import type { ServerEnv } from "../config/env.js";

export type UserSupabaseClient = SupabaseClient<Database>;

export type AuthenticatedUser = {
  accessToken: string;
  email: string;
  id: string;
  userMetadata: Record<string, unknown>;
};

export type RequestAuthenticator = {
  authenticate(
    request: Pick<FastifyRequest, "headers">,
  ): Promise<AuthenticatedUser | null>;
};

export function createLocalRequestAuthenticator(): RequestAuthenticator {
  return {
    async authenticate() {
      return {
        id: LOCAL_USER_ID,
        email: LOCAL_USER_EMAIL,
        accessToken: "local",
        userMetadata: { display_name: LOCAL_USER_NAME, local: true },
      };
    },
  };
}

export function createUserSupabaseClientFactory(
  env: Pick<ServerEnv, "supabaseUrl" | "supabaseServiceRoleKey">,
) {
  let client: UserSupabaseClient | undefined;
  return (_accessToken: string): UserSupabaseClient => {
    if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
      throw new Error(
        "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for local database access.",
      );
    }
    client ??= createClient<Database>(
      env.supabaseUrl,
      env.supabaseServiceRoleKey,
      {
        auth: { autoRefreshToken: false, persistSession: false },
      },
    );
    return client;
  };
}

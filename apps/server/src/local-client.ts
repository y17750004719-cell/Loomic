import type { ServerEnv } from "./config/env.js";
import { createRepositoryClient } from "./database/repositories.js";
import { createMediaDatabase } from "./features/uploads/media-persistence-service.js";

/** Assemble business write policies above the database/query infrastructure. */
export function createLocalClient(
  env: Pick<ServerEnv, "localStorageRoot" | "port"> & { dataRoot?: string },
) {
  return createRepositoryClient(env, createMediaDatabase(env));
}

export function createLocalClientFactory(
  env: Pick<ServerEnv, "dataRoot" | "localStorageRoot" | "port">,
) {
  const client = createLocalClient(env);
  return (_accessToken: string) => client;
}

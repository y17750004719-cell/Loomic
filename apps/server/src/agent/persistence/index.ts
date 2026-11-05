import { join } from "node:path";
import type {
  BaseCheckpointSaver,
  BaseStore,
} from "@langchain/langgraph-checkpoint";
import type { ServerEnv } from "../../config/env.js";
import { createMediaDatabase } from "../../features/uploads/media-persistence-service.js";
import { FileCheckpointer } from "./file-checkpointer.js";
import { FileStore } from "./file-store.js";

export type AgentPersistence = {
  checkpointer: BaseCheckpointSaver;
  store: BaseStore;
};
export type AgentPersistenceService = {
  getPersistence(): Promise<AgentPersistence | null>;
};

export function createAgentPersistenceService(
  env: Pick<ServerEnv, "dataRoot"> &
    Partial<Pick<ServerEnv, "localStorageRoot" | "port">>,
): AgentPersistenceService {
  const db = createMediaDatabase({
    dataRoot: env.dataRoot,
    localStorageRoot: env.localStorageRoot ?? join(env.dataRoot, "storage"),
    port: env.port ?? 3001,
  });
  const persistence = {
    checkpointer: new FileCheckpointer(
      db,
      `http://localhost:${env.port ?? 3001}`,
    ),
    store: new FileStore(db),
  };
  return {
    async getPersistence() {
      return persistence;
    },
  };
}

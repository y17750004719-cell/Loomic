import type {
  BaseCheckpointSaver,
  BaseStore,
} from "@langchain/langgraph-checkpoint";
import type { ServerEnv } from "../../config/env.js";
import { FileDatabase } from "../../database/file-store.js";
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
    Partial<Pick<ServerEnv, "localStorageRoot">>,
): AgentPersistenceService {
  const db = new FileDatabase(env.dataRoot, env.localStorageRoot);
  const persistence = {
    checkpointer: new FileCheckpointer(db),
    store: new FileStore(db),
  };
  return {
    async getPersistence() {
      return persistence;
    },
  };
}

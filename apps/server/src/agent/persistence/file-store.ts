import {
  BaseStore,
  InMemoryStore,
  type Operation,
  type OperationResults,
} from "@langchain/langgraph-checkpoint";
import { tableRows } from "../../database/file-store.js";
import type { FileDatabase } from "../../database/file-store.js";
import {
  REFERENCE_TABLES,
  synchronizeAssetReferences,
} from "../../features/uploads/asset-reference-service.js";

/** Replay persisted values through the public Store API, including filtering. */
export class FileStore extends BaseStore {
  constructor(private db: FileDatabase) {
    super();
  }

  batch<Op extends Operation[]>(operations: Op): Promise<OperationResults<Op>> {
    return this.db.transaction(
      async (state) => {
        const memory = new InMemoryStore();
        for (const item of tableRows(state, "agent_store")) {
          await memory.put(
            item.namespace as string[],
            String(item.key),
            item.value as Record<string, unknown>,
          );
        }
        const results = await memory.batch(operations);
        for (const result of results as unknown[]) {
          for (const item of Array.isArray(result) ? result : [result]) {
            if (
              !item ||
              typeof item !== "object" ||
              !("key" in item) ||
              !("namespace" in item)
            )
              continue;
            const saved = tableRows(state, "agent_store").find(
              (row) =>
                row.key === item.key &&
                JSON.stringify(row.namespace) ===
                  JSON.stringify(item.namespace),
            );
            if (saved) {
              Object.assign(item, {
                createdAt: new Date(String(saved.created_at)),
                updatedAt: new Date(String(saved.updated_at)),
              });
            }
          }
        }
        for (const operation of operations) {
          if (!("value" in operation)) continue;
          const namespace = JSON.stringify(operation.namespace);
          const index = tableRows(state, "agent_store").findIndex(
            (item) =>
              JSON.stringify(item.namespace) === namespace &&
              item.key === operation.key,
          );
          if (operation.value === null) {
            if (index >= 0) tableRows(state, "agent_store").splice(index, 1);
          } else {
            const old =
              index >= 0 ? tableRows(state, "agent_store")[index] : undefined;
            const item = {
              namespace: operation.namespace,
              key: operation.key,
              value: operation.value,
              created_at: old?.created_at ?? new Date().toISOString(),
              updated_at: new Date().toISOString(),
            };
            if (index >= 0) tableRows(state, "agent_store")[index] = item;
            else tableRows(state, "agent_store").push(item);
          }
        }
        synchronizeAssetReferences(state);
        return results;
      },
      [...REFERENCE_TABLES],
    );
  }
}

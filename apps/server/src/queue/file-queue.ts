import { setTimeout as delay } from "node:timers/promises";
import { tableRows } from "../database/file-store.js";
import { FileDatabase } from "../database/file-store.js";
import { enqueue } from "../database/operations.js";

export type FileQueueMessage<T = Record<string, unknown>> = {
  msg_id: number;
  read_ct: number;
  enqueued_at: string;
  vt: string;
  message: T;
};

export function createFileQueue(dataRoot: string) {
  const db = new FileDatabase(dataRoot);
  let closed = false;
  const client = {
    send: (queue: string, payload: Record<string, unknown>, seconds = 0) =>
      db.transaction(
        (state) => enqueue(state, queue, payload, seconds),
        ["queue_messages"],
      ),
    read<T = Record<string, unknown>>(
      queue: string,
      vt: number,
      qty: number,
    ): Promise<FileQueueMessage<T>[]> {
      if (closed) return Promise.resolve([]);
      return db.transaction(
        (state) => {
          const now = Date.now();
          const messages = tableRows(state, "queue_messages")
            .filter((m) => m.queue === queue && Date.parse(String(m.vt)) <= now)
            .slice(0, qty);
          for (const message of messages) {
            message.read_ct = Number(message.read_ct) + 1;
            message.vt = new Date(now + vt * 1000).toISOString();
          }
          return messages as unknown as FileQueueMessage<T>[];
        },
        ["queue_messages"],
      );
    },
    async readWithPoll<T = Record<string, unknown>>(
      queue: string,
      vt: number,
      qty: number,
      maxPollSeconds = 5,
      pollIntervalMs = 500,
    ): Promise<FileQueueMessage<T>[]> {
      const until = Date.now() + maxPollSeconds * 1000;
      while (!closed) {
        const messages = await client.read<T>(queue, vt, qty);
        if (messages.length || Date.now() >= until) return messages;
        await delay(Math.min(pollIntervalMs, Math.max(1, until - Date.now())));
      }
      return [];
    },
    deleteMsg: (queue: string, msgId: number) =>
      db.transaction(
        (state) => {
          const before = tableRows(state, "queue_messages").length;
          state.queue_messages = tableRows(state, "queue_messages").filter(
            (m) => m.queue !== queue || m.msg_id !== msgId,
          );
          return state.queue_messages.length < before;
        },
        ["queue_messages"],
      ),
    archive: (queue: string, msgId: number) => client.deleteMsg(queue, msgId),
    setVt: (queue: string, msgId: number, vt: number) =>
      db.transaction(
        (state) => {
          const message = tableRows(state, "queue_messages").find(
            (m) => m.queue === queue && m.msg_id === msgId,
          );
          if (message)
            message.vt = new Date(Date.now() + vt * 1000).toISOString();
        },
        ["queue_messages"],
      ),
    async shutdown() {
      closed = true;
    },
  };
  return client;
}

export type FileQueue = ReturnType<typeof createFileQueue>;

import { setTimeout as delay } from "node:timers/promises";
import type Database from "better-sqlite3";
import { FileDatabase, guardDatabaseWrites } from "../database/file-store.js";
import { enqueue } from "../database/operations.js";

export type FileQueueMessage<T = Record<string, unknown>> = {
  msg_id: number;
  read_ct: number;
  enqueued_at: string;
  vt: string;
  message: T;
};

export type QueueClaim = { queue: string; messageId: number; version: number };

export class QueueLeaseLostError extends Error {
  readonly code = "queue_lease_lost";
}

function ownsClaim(
  database: Database.Database,
  { queue, messageId, version }: QueueClaim,
) {
  return (
    Number.isSafeInteger(version) &&
    version > 0 &&
    Boolean(
      database
        .prepare(`SELECT 1 FROM queue_messages
    WHERE queue=? AND msg_id=? AND json_extract(data,'$.read_ct')=? AND vt>?`)
        .get(queue, messageId, version, new Date().toISOString()),
    )
  );
}

export function withQueueClaim<T>(
  root: string,
  claim: QueueClaim,
  work: () => T,
): T {
  return guardDatabaseWrites(
    root,
    (database) => {
      if (!ownsClaim(database, claim))
        throw new QueueLeaseLostError(
          "Worker no longer holds the queue lease.",
        );
    },
    work,
  );
}

export function createFileQueue(dataRoot: string) {
  const db = new FileDatabase(dataRoot);
  let closed = false;
  const applyClaim = async (claim: QueueClaim, apply: () => boolean) => {
    try {
      return await db.withWriteLock(
        () => ownsClaim(db.sqlite, claim) && apply(),
      );
    } catch (error) {
      if (error instanceof QueueLeaseLostError) return false;
      throw error;
    }
  };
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
      return (async () => {
        await db.ready();
        const now = new Date().toISOString();
        // Empty polls use the queue index and never acquire the file/media lock.
        if (
          !db.sqlite
            .prepare(
              "SELECT 1 FROM queue_messages WHERE queue=? AND vt<=? LIMIT 1",
            )
            .get(queue, now)
        )
          return [];
        return db.withWriteLock(() =>
          db.sqlite
            .transaction(() => {
              const rows = db.sqlite
                .prepare(
                  "SELECT _key,data FROM queue_messages WHERE queue=? AND vt<=? ORDER BY msg_id LIMIT ?",
                )
                .all(
                  queue,
                  new Date().toISOString(),
                  Math.max(0, Math.floor(qty)),
                ) as {
                _key: string;
                data: string;
              }[];
              const update = db.sqlite.prepare(
                "UPDATE queue_messages SET data=? WHERE _key=?",
              );
              return rows.map((row) => {
                const message = JSON.parse(row.data);
                message.read_ct = Number(message.read_ct) + 1;
                message.vt = new Date(Date.now() + vt * 1000).toISOString();
                update.run(JSON.stringify(message), row._key);
                return message as FileQueueMessage<T>;
              });
            })
            .immediate(),
        );
      })();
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
    deleteMsg: (claim: QueueClaim) =>
      applyClaim(
        claim,
        () =>
          db.sqlite
            .prepare("DELETE FROM queue_messages WHERE queue=? AND msg_id=?")
            .run(claim.queue, claim.messageId).changes > 0,
      ),
    archive: (claim: QueueClaim) => client.deleteMsg(claim),
    setVt: (claim: QueueClaim, vt: number) =>
      applyClaim(
        claim,
        () =>
          db.sqlite
            .prepare(
              "UPDATE queue_messages SET data=json_set(data,'$.vt',?) WHERE queue=? AND msg_id=?",
            )
            .run(
              new Date(Date.now() + vt * 1000).toISOString(),
              claim.queue,
              claim.messageId,
            ).changes > 0,
      ),
    async shutdown() {
      closed = true;
    },
  };
  return client;
}

export type FileQueue = ReturnType<typeof createFileQueue>;

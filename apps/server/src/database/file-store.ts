import assert from "node:assert/strict";
import { cp, lstat, mkdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type Database from "better-sqlite3";
import lockfile from "proper-lockfile";
import { resolveDataRoot } from "../config/data-root.js";
import {
  REFERENCE_TABLES,
  synchronizeAssetReferences,
} from "../features/uploads/asset-reference-service.js";
import { externalizeMedia, mediaWorkspace } from "./inline-media.js";
import { getSqlite, recordKey, sqlTable } from "./sqlite-connection.js";
import { GROUPS } from "./tables.js";
export type RecordData = Record<string, unknown>;
export type FileState = Record<string, RecordData[]>;
export type FileMove = { source: string; destination: string };
export const PUBLIC_TABLES = Object.entries(GROUPS)
  .filter(([name]) => !name.startsWith("agent-"))
  .flatMap(([, tables]) => tables);
export function tableRows(state: FileState, table: string) {
  const rows = state[table];
  if (!rows) throw new Error(`Table not loaded in transaction: ${table}`);
  return rows;
}
async function moveFile(move: FileMove) {
  try {
    await lstat(move.source);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  await mkdir(dirname(move.destination), { recursive: true, mode: 0o700 });
  try {
    await rename(move.source, move.destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    await cp(move.source, move.destination, { recursive: true, force: true });
    await rm(move.source, { recursive: true, force: true });
  }
}
// The service contract stays stable; hot reads use indexed SQL without the media write lock.
export class FileDatabase {
  constructor(
    readonly root = resolveDataRoot(),
    readonly storageRoot = join(root, "storage"),
  ) {}
  get sqlite(): Database.Database {
    return getSqlite(this.root);
  }
  rows(table: string): RecordData[] {
    return (
      this.sqlite
        .prepare(`SELECT data FROM ${sqlTable(table)} ORDER BY rowid`)
        .all() as { data: string }[]
    ).map((row) => JSON.parse(row.data));
  }
  async withWriteLock<T>(operation: () => T | Promise<T>) {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const release = await lockfile.lock(this.root, {
      lockfilePath: join(this.root, ".database.lock"),
      stale: 30000,
      retries: { retries: 300, minTimeout: 20, maxTimeout: 200 },
    });
    try {
      await this.recover();
      return await operation();
    } finally {
      await release();
    }
  }
  async ready() {
    if (this.sqlite.prepare("SELECT 1 FROM file_commits LIMIT 1").get())
      await this.withWriteLock(() => undefined);
  }
  private apply(
    changes: Record<string, { remove: string[]; put: [string, string][] }>,
  ) {
    for (const [table, diff] of Object.entries(changes)) {
      const del = this.sqlite.prepare(
        `DELETE FROM ${sqlTable(table)} WHERE _key=?`,
      );
      const put = this.sqlite.prepare(
        `INSERT INTO ${sqlTable(table)}(_key,data) VALUES (?,?) ON CONFLICT(_key) DO UPDATE SET data=excluded.data`,
      );
      for (const key of diff.remove) del.run(key);
      for (const row of diff.put) put.run(...row);
    }
  }
  private async recover() {
    const pending = this.sqlite
      .prepare("SELECT data FROM file_commits WHERE id=1")
      .get() as { data: string } | undefined;
    if (!pending) return;
    const { changes, moves } = JSON.parse(pending.data);
    for (const move of moves) await moveFile(move);
    this.sqlite.transaction(() => {
      this.apply(changes);
      this.sqlite.exec("DELETE FROM file_commits");
    })();
  }
  async transaction<T>(
    operation: (state: FileState, moves: FileMove[]) => T | Promise<T>,
    tables?: string[],
  ): Promise<T> {
    return this.withWriteLock(async () => {
      const names = [...new Set(tables ?? Object.values(GROUPS).flat())];
      const state: FileState = {};
      const before: Record<string, Map<string, string>> = {};
      for (const name of names) {
        state[name] = this.rows(name);
        before[name] = new Map(
          state[name].map((row) => [recordKey(row), JSON.stringify(row)]),
        );
      }
      const moves: FileMove[] = [];
      let result = await operation(state, moves);
      if (state.asset_objects) {
        let changed = false;
        for (const name of names) {
          if (
            ["asset_objects", "asset_references", "checkpoint_assets"].includes(
              name,
            )
          )
            continue;
          const rows = tableRows(state, name);
          const previous = before[name];
          assert(previous);
          for (const [index, row] of rows.entries()) {
            const serialized = JSON.stringify(row);
            if (
              previous.get(recordKey(row)) === serialized ||
              !serialized.includes("data:image/")
            )
              continue;
            rows[index] = await externalizeMedia(
              row,
              this.storageRoot,
              state.asset_objects,
              mediaWorkspace(state, row),
            );
            changed = true;
          }
        }
        if (changed) {
          result = await externalizeMedia(
            result,
            this.storageRoot,
            state.asset_objects,
            mediaWorkspace(state),
          );
          if (REFERENCE_TABLES.every((table) => state[table]))
            synchronizeAssetReferences(state);
        }
      }
      const changes: Record<
        string,
        { remove: string[]; put: [string, string][] }
      > = {};
      for (const name of names) {
        const current = new Map(
          tableRows(state, name).map((row) => [
            recordKey(row),
            JSON.stringify(row),
          ]),
        );
        const previous = before[name];
        assert(previous);
        const remove = [...previous.keys()].filter((key) => !current.has(key));
        const put = [...current].filter(
          ([key, value]) => previous.get(key) !== value,
        );
        if (remove.length || put.length) changes[name] = { remove, put };
      }
      if (moves.length) {
        this.sqlite
          .prepare("INSERT INTO file_commits VALUES (1,?)")
          .run(JSON.stringify({ changes, moves }));
        // Intent survives a crash; recovery completes moves before committing metadata.
        await this.recover();
      } else if (Object.keys(changes).length)
        this.sqlite.transaction(() => this.apply(changes))();
      return result;
    });
  }
}

import assert from "node:assert/strict";
import { mkdirSync, unlinkSync } from "node:fs";
import { cp, lstat, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { dirname } from "node:path";
import Conf from "conf";
import lockfile from "proper-lockfile";
import { resolveDataRoot } from "../config/data-root.js";
import { REFERENCE_TABLES } from "../features/uploads/asset-reference-service.js";

export type RecordData = Record<string, unknown>;
export type FileState = Record<string, RecordData[]>;
export type FileMove = { source: string; destination: string };

async function moveFile(move: FileMove): Promise<boolean> {
  try {
    await lstat(move.source);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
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
  return true;
}

export function tableRows(state: FileState, table: string): RecordData[] {
  const rows = state[table];
  if (!rows) throw new Error(`Table not loaded in transaction: ${table}`);
  return rows;
}

const GROUPS: Record<string, string[]> = {
  profiles: ["profiles"],
  workspaces: ["workspaces", "workspace_settings"],
  projects: ["projects"],
  canvases: ["canvases"],
  chats: ["chat_sessions", "chat_messages", "agent_runs"],
  jobs: ["background_jobs", "queue_messages"],
  assets: ["asset_objects", "assets", "asset_references", "checkpoint_assets"],
  skills: ["skills", "skill_files", "workspace_skills"],
  "agent-checkpoints": ["agent_checkpoints"],
  "agent-store": ["agent_store"],
};
export const PUBLIC_TABLES = Object.entries(GROUPS)
  .filter(([name]) => !name.startsWith("agent-"))
  .flatMap(([, tables]) => tables);

/** One lock covers readers, writers and recovery across API/Worker processes. */
export class FileDatabase {
  constructor(readonly root = resolveDataRoot()) {}

  async transaction<T>(
    operation: (state: FileState, moves: FileMove[]) => T | Promise<T>,
    tables?: string[],
  ): Promise<T> {
    mkdirSync(this.root, { recursive: true, mode: 0o700 });
    const release = await lockfile.lock(this.root, {
      lockfilePath: join(this.root, ".database.lock"),
      stale: 30_000,
      // A killed writer's lease must expire before the next process gives up.
      retries: { retries: 300, minTimeout: 20, maxTimeout: 200 },
    });
    try {
      const groups = Object.entries(GROUPS).filter(
        ([, names]) => !tables || names.some((name) => tables.includes(name)),
      );
      const journal = this.open<{
        files?: Record<string, FileState>;
        moves?: FileMove[];
      }>(".transaction");
      const pending = journal.get("files");
      if (pending) {
        for (const move of journal.get("moves") ?? []) await moveFile(move);
        for (const [name, contents] of Object.entries(pending)) {
          if (!Object.hasOwn(GROUPS, name))
            throw new Error(`Invalid transaction group: ${name}`);
          this.open<FileState>(name).store = contents;
        }
        unlinkSync(journal.path);
      }
      const stores = Object.fromEntries(
        groups.map(([name]) => [name, this.open<FileState>(name)]),
      );
      const state: FileState = {};
      const before: Record<string, string> = {};
      for (const [name, tables] of groups) {
        const store = stores[name];
        assert(store);
        const contents = store.store;
        before[name] = JSON.stringify(contents);
        for (const table of tables) {
          const rows = contents[table] ?? [];
          if (
            !Array.isArray(rows) ||
            rows.some(
              (row) => !row || typeof row !== "object" || Array.isArray(row),
            )
          ) {
            throw new Error(`Invalid local data in ${name}.json: ${table}`);
          }
          state[table] = rows;
        }
      }
      const moves: FileMove[] = [];
      const result = await operation(state, moves);
      const changed: Record<string, FileState> = {};
      for (const [name, tables] of groups) {
        const contents = Object.fromEntries(
          tables.map((table) => [table, tableRows(state, table)]),
        );
        if (JSON.stringify(contents) !== before[name]) changed[name] = contents;
      }
      if (Object.keys(changed).length || moves.length) {
        // Replay the committed snapshot after a crash between table-file writes.
        journal.store = { files: changed, moves };
        const moved: FileMove[] = [];
        try {
          for (const move of moves) if (await moveFile(move)) moved.push(move);
        } catch (error) {
          // Before metadata commits, restore staged files or leave the journal for recovery.
          for (const move of moved.reverse())
            await moveFile({
              source: move.destination,
              destination: move.source,
            });
          unlinkSync(journal.path);
          throw error;
        }
        for (const [name, contents] of Object.entries(changed)) {
          const store = stores[name];
          assert(store);
          store.store = contents;
        }
        unlinkSync(journal.path);
      }
      return result;
    } finally {
      await release();
    }
  }

  private open<T extends Record<string, unknown>>(name: string) {
    return new Conf<T>({
      cwd: this.root,
      configName: name,
      configFileMode: 0o600,
      clearInvalidConfig: false,
      accessPropertiesByDotNotation: false,
    });
  }
}

import { createHash } from "node:crypto";
import type Database from "better-sqlite3";

type Node =
  | ["value", unknown]
  | ["array", string[]]
  | ["object", [string, string][]];

/** Content addressed JSON shares unchanged messages across every checkpoint and branch. */
export class CheckpointCodec {
  private read: Database.Statement;
  private put: Database.Statement;
  private decoded = new Map<string, unknown>();
  constructor(db: Database.Database) {
    this.read = db.prepare("SELECT data FROM checkpoint_blobs WHERE hash=?");
    this.put = db.prepare(
      "INSERT OR IGNORE INTO checkpoint_blobs VALUES (?,?)",
    );
  }
  encode(value: unknown): string {
    const json = JSON.stringify(value);
    let node: Node;
    if (json.length < 8192 || !value || typeof value !== "object")
      node = ["value", value];
    else if (Array.isArray(value))
      node = ["array", value.map((v) => this.encode(v))];
    else
      node = [
        "object",
        Object.entries(value).map(
          ([k, v]) => [k, this.encode(v)] as [string, string],
        ),
      ];
    const data = JSON.stringify(node);
    const hash = createHash("sha256").update(data).digest("hex");
    this.put.run(hash, data);
    return hash;
  }
  decode(hash: string): unknown {
    if (this.decoded.has(hash)) return this.decoded.get(hash);
    const row = this.read.get(hash) as { data: string } | undefined;
    if (!row) throw new Error(`Missing checkpoint blob ${hash}`);
    const [kind, value] = JSON.parse(row.data) as Node;
    const result =
      kind === "value"
        ? value
        : kind === "array"
          ? value.map((h) => this.decode(h))
          : Object.fromEntries(value.map(([k, h]) => [k, this.decode(h)]));
    this.decoded.set(hash, result);
    return result;
  }
}

/** Sweep only blobs unreachable from all retained branches and pending writes. */
export function collectCheckpointBlobs(db: Database.Database) {
  const rows = db.prepare("SELECT hash,data FROM checkpoint_blobs").all() as {
    hash: string;
    data: string;
  }[];
  const nodes = new Map(rows.map((row) => [row.hash, row.data]));
  const keep = new Set<string>();
  const visit = (hash: string) => {
    if (keep.has(hash)) return;
    const data = nodes.get(hash);
    if (!data) throw new Error(`Missing checkpoint blob ${hash}`);
    keep.add(hash);
    const [kind, value] = JSON.parse(data) as Node;
    if (kind === "array") for (const next of value) visit(next);
    if (kind === "object") for (const [, next] of value) visit(next);
  };
  for (const row of db.prepare("SELECT data FROM agent_checkpoints").all() as {
    data: string;
  }[]) {
    const snapshot = JSON.parse(row.data).snapshot;
    for (const hash of [
      ...(snapshot.storage?.slice(0, 2) ?? []),
      ...Object.values(snapshot.writes).map((v) => (v as string[])[2]),
    ])
      visit(hash);
  }
  const remove = db.prepare("DELETE FROM checkpoint_blobs WHERE hash=?");
  let removed = 0;
  for (const { hash } of rows)
    if (!keep.has(hash)) removed += remove.run(hash).changes;
  return removed;
}

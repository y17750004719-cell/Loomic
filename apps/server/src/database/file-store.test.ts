import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, it } from "vitest";
import { tableRows } from "./file-store.js";
import { FileDatabase } from "./file-store.js";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0))
    await rm(root, { recursive: true, force: true });
});
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "loomic-file-db-"));
  roots.push(root);
  return new FileDatabase(root);
}

it("recovers a lock left by a killed writer before exhausting startup retries", async () => {
  const db = await fixture();
  const source = new URL("./file-store.ts", import.meta.url).href;
  const code = `import { FileDatabase } from ${JSON.stringify(source)}; await new FileDatabase(process.argv[1]).transaction(async () => { process.stdout.write("locked"); await new Promise(() => setInterval(() => {}, 1000)); }, ["profiles"]);`;
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", code, db.root],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  try {
    await once(child.stdout, "data");
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
    expect(await db.transaction(() => "recovered", ["profiles"])).toBe(
      "recovered",
    );
  } finally {
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGKILL");
  }
}, 45_000);

it("rolls back failed multi-table changes and replays an interrupted commit", async () => {
  const db = await fixture();
  await expect(
    db.transaction((state) => {
      tableRows(state, "profiles").push({ id: "uncommitted" });
      throw new Error("stop");
    }),
  ).rejects.toThrow("stop");
  expect(await db.transaction((state) => state.profiles)).toEqual([]);
  db.sqlite.prepare("INSERT INTO file_commits VALUES (1,?)").run(
    JSON.stringify({
      moves: [],
      changes: {
        profiles: {
          remove: [],
          put: [["committed", JSON.stringify({ id: "committed" })]],
        },
        projects: {
          remove: [],
          put: [["project-1", JSON.stringify({ id: "project-1" })]],
        },
      },
    }),
  );
  const restored = await new FileDatabase(db.root).transaction((state) => ({
    profiles: state.profiles,
    projects: state.projects,
  }));
  expect(restored).toEqual({
    profiles: [{ id: "committed" }],
    projects: [{ id: "project-1" }],
  });
});

it("preserves invalid JSON instead of silently resetting user data", async () => {
  const db = await fixture();
  await writeFile(join(db.root, "projects.json"), "{broken");
  await expect(db.transaction(() => undefined)).rejects.toThrow();
  expect(await readFile(join(db.root, "projects.json"), "utf8")).toBe(
    "{broken",
  );
});

it("serializes read-modify-write transactions in separate processes", async () => {
  const db = await fixture();
  await db.transaction((state) => {
    state.profiles = [{ counter: 0 }];
  });
  const source = new URL("./file-store.ts", import.meta.url).href;
  const code = `import { FileDatabase } from ${JSON.stringify(source)}; const db = new FileDatabase(process.argv[1]); for (let i=0;i<10;i++) await db.transaction(s => { s.profiles[0].counter++; }, ["profiles"]);`;
  await Promise.all(
    Array.from({ length: 3 }, () =>
      promisify(execFile)(process.execPath, [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        code,
        db.root,
      ]),
    ),
  );
  expect(
    await db.transaction((state) => tableRows(state, "profiles")[0]?.counter),
  ).toBe(30);
}, 30_000);

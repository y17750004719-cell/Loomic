import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../apps/server/", import.meta.url));
const workersOnly = process.argv[2] !== undefined;
const workerCount = workersOnly ? Number(process.argv[2]) : 1;
if (workersOnly && ![2, 3].includes(workerCount))
  throw new Error("Usage: dev-server.mjs [2|3] (worker count, without API)");
const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
const pidFile = `${dataDir}/.dev-server.pid`;
if (!workersOnly) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  writeFileSync(pidFile, String(process.pid), { mode: 0o600 });
}
process.on("exit", () => {
  if (workersOnly) return;
  try {
    if (readFileSync(pidFile, "utf8") === String(process.pid))
      unlinkSync(pidFile);
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error.message);
  }
});
const entries = [
  ...(!workersOnly ? [{ name: "server" }] : []),
  ...Array.from({ length: workerCount }, (_, i) => ({
    name: "worker",
    workerId: workersOnly ? `w${i + 1}` : undefined,
  })),
];
const children = entries.map(({ name, workerId }) =>
  spawn(
    process.execPath,
    [
      "--watch",
      "--env-file=../../.env.local",
      "--import",
      "tsx",
      `src/${name}.ts`,
    ],
    {
      cwd,
      stdio: "inherit",
      env: { ...process.env, ...(workerId ? { WORKER_ID: workerId } : {}) },
    },
  ),
);
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
}
process.on("SIGINT", () => stop(130));
process.on("SIGTERM", () => stop(143));
for (const child of children) {
  child.on("error", (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on("exit", (code) => stop(code ?? 1));
}

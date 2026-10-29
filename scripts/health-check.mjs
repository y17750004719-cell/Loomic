import { access, readFile, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";

const root = fileURLToPath(new URL("../", import.meta.url));
let env = { ...process.env };
try {
  env = {
    ...parse(await readFile(resolve(root, ".env.local"), "utf8")),
    ...env,
  };
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const dataRoot = resolve(
  root,
  (env.LOOMIC_DATA_ROOT || "data").replace(/^~\//, `${homedir()}/`),
);
console.log(`Node.js: ${process.version}`);
console.log(`项目数据：${dataRoot}`);
for (const path of ["node_modules", ".env.local"]) {
  try {
    await access(resolve(root, path));
    console.log(`✓ ${path}`);
  } catch {
    console.log(`✗ 缺少 ${path}`);
    process.exitCode = 1;
  }
}
try {
  const files = (await readdir(dataRoot)).filter((name) =>
    name.endsWith(".json"),
  );
  for (const file of files)
    JSON.parse(await readFile(resolve(dataRoot, file), "utf8"));
  console.log(`✓ ${files.length} 个 JSON 数据文件可读`);
} catch (error) {
  if (error.code === "ENOENT") console.log("首次启动将创建数据目录。");
  else {
    console.log("✗ 数据文件读取失败，请检查 JSON 或权限。");
    process.exitCode = 1;
  }
}
for (const [label, url] of [
  ["API", `http://127.0.0.1:${env.LOOMIC_SERVER_PORT || "3001"}/api/health`],
  ["Web", "http://127.0.0.1:3000"],
]) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    console.log(`${response.ok ? "✓" : "✗"} ${label}: HTTP ${response.status}`);
    if (!response.ok) process.exitCode = 1;
  } catch {
    console.log(`○ ${label} 未运行；可通过启动脚本启动。`);
  }
}

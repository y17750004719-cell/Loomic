import path from "node:path";
import { defineConfig } from "vitest/config";

import { resolveFromPackageDir } from "../../tests/vitest-package-resolve.js";

const repoRoot = path.resolve(__dirname, "../..");
const testsDir = path.resolve(repoRoot, "tests/addons/zhenzhen");
export default defineConfig({
  root: __dirname,
  server: { fs: { allow: [repoRoot] } },
  plugins: [resolveFromPackageDir(__dirname, testsDir)],
  test: { dir: testsDir, include: ["**/*.test.ts"] },
});

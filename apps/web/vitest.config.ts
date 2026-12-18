import path from "node:path";
import { defineConfig } from "vitest/config";
import { resolveFromPackageDir } from "../../tests/vitest-package-resolve.js";

const repoRoot = path.resolve(__dirname, "../..");
const testsDir = path.resolve(repoRoot, "tests/web");

export default defineConfig({
  root: __dirname,
  server: { fs: { allow: [repoRoot] } },
  plugins: [resolveFromPackageDir(__dirname, testsDir)],
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  test: {
    dir: testsDir,
    include: ["**/*.test.{ts,tsx}"],
    maxWorkers: 4,
    environment: "jsdom",
    coverage: {
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.d.ts"],
      thresholds: {
        statements: 60,
      },
    },
  },
});

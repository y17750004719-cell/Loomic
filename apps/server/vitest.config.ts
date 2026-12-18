import path from "node:path";
import { defineConfig } from "vitest/config";
import { resolveFromPackageDir } from "../../tests/vitest-package-resolve.js";

// Fast unit coverage gate. External provider adapters, process entrypoints,
// and integration paths are exercised by their dedicated tests.
const repoRoot = path.resolve(__dirname, "../..");
const testsDir = path.resolve(repoRoot, "tests/server");

export default defineConfig({
  root: __dirname,
  server: { fs: { allow: [repoRoot] } },
  plugins: [resolveFromPackageDir(__dirname, testsDir)],
  test: {
    dir: testsDir,
    include: ["**/*.test.ts"],
    maxWorkers: 4,
    coverage: {
      provider: "v8",
      include: [
        "src/agent/responses-fetch.ts",
        "src/agent/stream-adapter.ts",
        "src/agent/workspace-skills.ts",
        "src/features/canvas/**/*.ts",
        "src/features/jobs/**/*.ts",
        "src/features/projects/project-service.ts",
        "src/features/settings/settings-service.ts",
        "src/features/uploads/upload-service.ts",
        "src/generation/utils.ts",
        "src/database/user.ts",
        "src/features/chat/chat-service.ts",
        "src/features/skills/skill-import-*.ts",
        "src/features/uploads/asset-reference-service.ts",
        "src/features/uploads/image-previews.ts",
        "src/http/uploads.ts",
        "src/http/route-helpers.ts",
        "src/queue/file-queue.ts",
        "src/utils/**/*.ts",
        "src/ws/connection-manager.ts",
        "src/ws/event-buffer.ts",
      ],
      exclude: ["src/**/*.d.ts", "src/**/types.ts"],
      thresholds: {
        statements: 70,
      },
    },
  },
});

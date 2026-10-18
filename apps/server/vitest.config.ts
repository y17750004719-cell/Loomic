import { defineConfig } from "vitest/config";

// Fast unit coverage gate. External provider adapters, process entrypoints,
// and Supabase-only integration paths are exercised by their dedicated tests.
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: [
        "src/agent/responses-fetch.ts",
        "src/agent/stream-adapter.ts",
        "src/agent/workspace-skills.ts",
        "src/features/canvas/**/*.ts",
        "src/features/credits/credit-service.ts",
        "src/features/credits/tier-guard.ts",
        "src/features/jobs/**/*.ts",
        "src/features/payments/**/*.ts",
        "src/features/projects/project-service.ts",
        "src/features/settings/settings-service.ts",
        "src/features/uploads/upload-service.ts",
        "src/generation/utils.ts",
        "src/queue/pgmq-client.ts",
        "src/supabase/user.ts",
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

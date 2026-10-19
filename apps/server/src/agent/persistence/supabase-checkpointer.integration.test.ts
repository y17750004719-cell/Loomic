import { expect, it } from "vitest";

import { createSupabaseCheckpointer } from "./supabase-checkpointer.js";

// Requires a local Supabase/Postgres instance with the langgraph schema enabled.
it.skipIf(process.env.LOOMIC_TEST_CHECKPOINT !== "1")(
  "creates a real Postgres checkpoint saver when integration prerequisites are enabled",
  async () => {
    const connectionString = process.env.SUPABASE_DB_URL;
    if (!connectionString) throw new Error("SUPABASE_DB_URL is required");
    const checkpointer = await createSupabaseCheckpointer({
      connectionString,
    });
    try {
      expect(checkpointer).toBeDefined();
    } finally {
      await checkpointer.end();
    }
  },
  15_000,
);

import { readFile } from "node:fs/promises";
import pg from "pg";
import { expect, it } from "vitest";

it.skipIf(process.env.LOOMIC_TEST_LOCAL_DB !== "1")(
  "keeps one local identity and closes retired browser database access",
  async () => {
    const client = new pg.Client({
      connectionString: process.env.SUPABASE_DB_URL,
      connectionTimeoutMillis: 8000,
    });
    await client.connect();
    try {
      const assertions = await readFile(
        new URL(
          "../../../../../supabase/tests/local_mode.sql",
          import.meta.url,
        ),
        "utf8",
      );
      await expect(client.query(assertions)).resolves.toBeDefined();
    } finally {
      await client.query("rollback");
      await client.end();
    }
  },
  15000,
);

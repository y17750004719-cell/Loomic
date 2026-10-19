import { loadServerEnv } from "../src/config/env.js";
import { migrateLocalStorage } from "../src/features/uploads/migrate-local-storage.js";
import { createAdminSupabaseClient } from "../src/supabase/admin.js";

const env = loadServerEnv();
try {
  const counts = await migrateLocalStorage(
    createAdminSupabaseClient(env),
    env.localStorageRoot,
  );
  console.log(JSON.stringify({ status: "complete", ...counts }));
} catch {
  console.error(
    "Storage migration failed. Source objects and existing local files were preserved; fix source access or file conflicts and rerun.",
  );
  process.exitCode = 1;
}

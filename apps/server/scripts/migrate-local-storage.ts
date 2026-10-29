import { loadServerEnv } from "../src/config/env.js";
import { migrateLocalStorage } from "../src/features/uploads/migrate-local-storage.js";
import { createLegacyStorage } from "./legacy-storage.js";

const env = loadServerEnv();
try {
  const counts = await migrateLocalStorage(
    createLegacyStorage(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
    ),
    env.localStorageRoot,
  );
  console.log(JSON.stringify({ status: "complete", ...counts }));
} catch {
  console.error(
    "Storage migration failed. Source objects and existing local files were preserved; fix source access or file conflicts and rerun.",
  );
  process.exitCode = 1;
}

import type Database from "better-sqlite3";

export function ensureRunningHubSchema(db: Database.Database) {
  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS rh_definitions(id TEXT PRIMARY KEY,workspace TEXT NOT NULL,workflow_id TEXT NOT NULL,revision INTEGER NOT NULL,archived INTEGER NOT NULL,UNIQUE(workspace,workflow_id));
    CREATE TABLE IF NOT EXISTS rh_revisions(id TEXT NOT NULL REFERENCES rh_definitions(id),revision INTEGER NOT NULL,data TEXT NOT NULL CHECK(json_valid(data)),PRIMARY KEY(id,revision));`);
    db.prepare("INSERT OR IGNORE INTO schema_migrations VALUES (2)").run();
  }).immediate();
}

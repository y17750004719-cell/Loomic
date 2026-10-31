import assert from "node:assert/strict";
import { constants } from "node:fs";
import { copyFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { resolveDataRoot } from "../apps/server/src/config/data-root.js";
import {
  FileDatabase,
  tableRows,
} from "../apps/server/src/database/file-store.js";
import {
  REFERENCE_TABLES,
  synchronizeAssetReferences,
} from "../apps/server/src/features/uploads/asset-reference-service.js";

/** Compact the reference index without deleting any actual checkpoint files. */
export async function cleanupCheckpointAssets(dataRoot: string) {
  const assetsPath = join(dataRoot, "assets.json");
  const result = await new FileDatabase(dataRoot).transaction(async (state) => {
    const rows = tableRows(state, "checkpoint_assets");
    const ids = new Set(rows.map((row) => row.id));
    const retained = tableRows(state, "asset_references").filter(
      (ref) => ref.reference_type === "agent_run" && ids.has(ref.reference_id),
    );
    const beforeBytes = (await stat(assetsPath)).size;
    const backupPath = `${assetsPath}.backup-${Date.now()}`;
    await copyFile(assetsPath, backupPath, constants.COPYFILE_EXCL);
    assert.equal((await stat(backupPath)).size, beforeBytes);
    const beforeValues = rows.reduce(
      (sum, row) => sum + (Array.isArray(row.values) ? row.values.length : 0),
      0,
    );
    synchronizeAssetReferences(state);
    for (const ref of retained) {
      assert(
        tableRows(state, "asset_references").some(
          (next) =>
            next.asset_id === ref.asset_id &&
            next.reference_type === ref.reference_type &&
            next.reference_id === ref.reference_id,
        ),
        `Checkpoint reference lost: ${ref.reference_id}/${ref.asset_id}`,
      );
    }
    return {
      backupPath,
      beforeBytes,
      checkpoints: rows.length,
      beforeValues,
      afterValues: rows.reduce(
        (sum, row) => sum + (Array.isArray(row.values) ? row.values.length : 0),
        0,
      ),
      preservedReferences: retained.length,
    };
  }, REFERENCE_TABLES);
  return { ...result, afterBytes: (await stat(assetsPath)).size };
}

if (basename(process.argv[1] ?? "") === "cleanup-checkpoint-assets.ts") {
  cleanupCheckpointAssets(
    resolveDataRoot(process.env.DATA_ROOT ?? process.env.LOOMIC_DATA_ROOT),
  )
    .then((result) =>
      console.log(JSON.stringify({ status: "complete", ...result }, null, 2)),
    )
    .catch((error) => {
      console.error("Checkpoint reference cleanup failed:", error);
      process.exitCode = 1;
    });
}

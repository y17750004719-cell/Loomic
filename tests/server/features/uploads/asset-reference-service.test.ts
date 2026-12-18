import { describe, expect, it } from "vitest";
import type { FileState } from "../../../../apps/server/src/database/file-store.js";
import { synchronizeAssetReferences } from "../../../../apps/server/src/features/uploads/asset-reference-service.js";

describe("checkpoint asset reference compaction", () => {
  it("replaces duplicate payloads with asset IDs and preserves references on subsequent syncs", () => {
    const payload = `${"history ".repeat(100_000)} oss://asset-a /api/uploads/asset-b/file`;
    const state: FileState = {
      asset_objects: ["asset-a", "asset-b"].map((id) => ({
        id,
        bucket: "project-assets",
        object_path: `workspace/${id}.png`,
      })),
      checkpoint_assets: [
        { id: "thread:a", thread_id: "a", values: [payload, payload] },
      ],
    };
    synchronizeAssetReferences(state);
    expect(state.checkpoint_assets?.[0]?.values).toEqual([
      "asset-a",
      "asset-b",
    ]);
    expect(state.asset_references).toHaveLength(2);
    const compacted = structuredClone(state);
    synchronizeAssetReferences(state);
    expect(state).toEqual(compacted);
  });

  it("registers legacy local paths before compacting them and keeps separate threads protected", () => {
    const state: FileState = {
      checkpoint_assets: [
        {
          id: "thread:a",
          thread_id: "a",
          values: ["oss://project-assets/workspace/image.png"],
        },
        {
          id: "thread:b",
          thread_id: "b",
          values: ["/api/local-files/project-assets/workspace/image.png"],
        },
      ],
    };
    synchronizeAssetReferences(state);
    expect(state.asset_objects).toHaveLength(1);
    const assetId = state.asset_objects?.[0]?.id;
    expect(state.checkpoint_assets?.map((row) => row.values)).toEqual([
      [assetId],
      [assetId],
    ]);
    expect(state.asset_references).toHaveLength(2);
    state.checkpoint_assets?.splice(0, 1);
    synchronizeAssetReferences(state);
    expect(state.asset_objects?.[0]?.deleted_at).toBeNull();
    expect(state.asset_references?.[0]?.reference_id).toBe("thread:b");
  });
});

import { describe, expect, it } from "vitest";
import {
  extractAssetIdFromReference,
  extractReferenceAssetIds,
} from "../../../../apps/server/src/agent/tools/reference-assets.js";

describe("reference asset extraction", () => {
  it("recognizes local references and deduplicates them in input order", () => {
    const uuid = "550e8400-e29b-41d4-a716-446655440000";
    expect(
      extractReferenceAssetIds([
        `asset:${uuid}`,
        uuid,
        "/api/uploads/media-1/file?download=1",
        "https://example.com/image.png",
        "oss://legacy-id",
      ]),
    ).toEqual([uuid, "media-1", "legacy-id"]);
    expect(
      extractAssetIdFromReference("data:image/png;base64,abc", {
        attachments: [
          { assetId: "upload-1", dataUri: "data:image/png;base64,abc" },
        ],
      }),
    ).toBe("upload-1");
    expect(
      extractAssetIdFromReference("data:image/png;base64,abc", {
        attachments: ["one", "two"].map((assetId) => ({
          assetId,
          dataUri: "data:image/png;base64,abc",
        })),
      }),
    ).toBeUndefined();
  });
});

// @vitest-environment node
import { existsSync } from "node:fs";
import { loadHomeDiscoveryCategories } from "@/lib/home-discovery-library";
import { loadHomeExampleCategories } from "@/lib/home-example-library";
import { describe, expect, it } from "vitest";

describe("bundled home seeds", () => {
  it("loads examples and discoveries with existing local asset paths", async () => {
    const [examples, discovery] = await Promise.all([
      loadHomeExampleCategories(),
      loadHomeDiscoveryCategories(),
    ]);
    expect(examples.flatMap(({ examples }) => examples)).toHaveLength(36);
    expect(discovery.flatMap(({ cases }) => cases)).toHaveLength(8);
    const assets = [
      ...examples.flatMap(({ examples }) =>
        examples.flatMap((card) => [
          ...card.previewImages,
          ...card.inputMentions.map(({ imgSrc }) => imgSrc),
        ]),
      ),
      ...discovery.flatMap(({ cases }) =>
        cases.flatMap((item) => [item.coverImageUrl, item.authorAvatarUrl]),
      ),
    ];
    expect(assets).toHaveLength(201);
    for (const asset of new Set(assets)) {
      expect(asset).toMatch(/^\/home-seeds\//);
      expect(
        existsSync(new URL(`../../apps/web/public${asset}`, import.meta.url)),
        asset,
      ).toBe(true);
    }
  });
});

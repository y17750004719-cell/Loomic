import { toHomeAssetUrl } from "./home-asset-url";
import type { HomeDiscoveryCategory } from "./home-discovery-seeds";
import { homeDiscoverySeedCategories } from "./home-discovery-seeds";

export async function loadHomeDiscoveryCategories(): Promise<
  HomeDiscoveryCategory[]
> {
  return normalizeHomeDiscoverySeeds();
}

function normalizeHomeDiscoverySeeds(): HomeDiscoveryCategory[] {
  return homeDiscoverySeedCategories.map((category) => ({
    ...category,
    cases: category.cases.map((item) => ({
      ...item,
      coverImageUrl: toHomeAssetUrl(item.coverImageUrl),
      authorAvatarUrl: toHomeAssetUrl(item.authorAvatarUrl),
    })),
  }));
}

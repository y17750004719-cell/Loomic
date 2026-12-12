import type { HomeDiscoveryCategory } from "./home-discovery-seeds";

export async function loadHomeDiscoveryCategories(): Promise<
  HomeDiscoveryCategory[]
> {
  const { default: categories } = await import("./home-discovery-seeds.json");
  return categories as HomeDiscoveryCategory[];
}

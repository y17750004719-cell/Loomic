import type { HomeExampleCategory } from "./home-example-seeds";

export async function loadHomeExampleCategories(): Promise<
  HomeExampleCategory[]
> {
  const { default: categories } = await import("./home-example-seeds.json");
  return categories as HomeExampleCategory[];
}

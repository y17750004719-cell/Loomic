import { mapHomeAssetUrls, toHomeAssetUrl } from "./home-asset-url";
import type { HomeExampleCategory } from "./home-example-seeds";
import { homeExampleSeedCategories } from "./home-example-seeds";

export async function loadHomeExampleCategories(): Promise<
  HomeExampleCategory[]
> {
  return normalizeHomeExampleSeeds();
}

function normalizeHomeExampleSeeds(): HomeExampleCategory[] {
  return homeExampleSeedCategories.map((category) => ({
    ...category,
    examples: category.examples.map((example) => ({
      ...example,
      previewImages: mapHomeAssetUrls(example.previewImages),
      inputMentions: example.inputMentions.map((mention) => ({
        ...mention,
        imgSrc: toHomeAssetUrl(mention.imgSrc),
      })),
    })),
  }));
}

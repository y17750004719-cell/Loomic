import type { Database } from "@loomic/shared";

import { mapHomeAssetUrls, toHomeAssetUrl } from "./home-asset-url";
import type { HomeExampleCategory, InputMention } from "./home-example-seeds";
import { homeExampleSeedCategories } from "./home-example-seeds";
import { getSupabaseBrowserClient } from "./supabase-browser";

type HomeExampleCategoryRow =
  Database["public"]["Tables"]["home_example_categories"]["Row"];
type HomeExampleExampleRow =
  Database["public"]["Tables"]["home_example_examples"]["Row"];

export function mapHomeExampleRows(
  categories: HomeExampleCategoryRow[],
  examples: HomeExampleExampleRow[],
): HomeExampleCategory[] {
  const examplesByCategory = new Map<string, HomeExampleExampleRow[]>();

  for (const example of examples) {
    const group = examplesByCategory.get(example.category_key) ?? [];
    group.push(example);
    examplesByCategory.set(example.category_key, group);
  }

  return [...categories]
    .sort((left, right) => left.sort_order - right.sort_order)
    .map((category) => ({
      key: category.key,
      label: category.label,
      dataType: category.data_type,
      ...(category.accent === "special" ? { accent: "special" as const } : {}),
      examples: [...(examplesByCategory.get(category.key) ?? [])]
        .sort((left, right) => left.sort_order - right.sort_order)
        .map((example) => ({
          title: example.title,
          prompt: example.prompt,
          previewImages: mapHomeAssetUrls(example.image_urls),
          inputMentions: mapInputMentions(example.input_mentions),
        })),
    }));
}

export async function loadHomeExampleCategories(): Promise<
  HomeExampleCategory[]
> {
  const supabase = getSupabaseBrowserClient();

  const [categoriesResult, examplesResult] = await Promise.all([
    supabase
      .from("home_example_categories")
      .select(
        "key, label, data_type, accent, sort_order, is_active, created_at, updated_at",
      )
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("home_example_examples")
      .select(
        "id, category_key, title, prompt, image_urls, input_mentions, sort_order, is_active, created_at, updated_at",
      )
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
  ]);

  if (categoriesResult.error) {
    throw categoriesResult.error;
  }

  if (examplesResult.error) {
    throw examplesResult.error;
  }

  const categories = categoriesResult.data ?? [];
  const examples = examplesResult.data ?? [];
  const mapped = mapHomeExampleRows(categories, examples);

  return mapped.length > 0 ? mapped : normalizeHomeExampleSeeds();
}

function mapInputMentions(value: unknown): InputMention[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((mention) => {
    if (!mention || typeof mention !== "object") return [];
    const candidate = mention as Partial<InputMention>;
    if (
      (candidate.type !== "image" && candidate.type !== "tool") ||
      typeof candidate.name !== "string" ||
      typeof candidate.imgSrc !== "string"
    ) {
      return [];
    }
    return [
      {
        type: candidate.type,
        name: candidate.name,
        imgSrc: toHomeAssetUrl(candidate.imgSrc),
      },
    ];
  });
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

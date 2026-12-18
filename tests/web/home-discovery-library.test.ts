import { loadHomeDiscoveryCategories } from "@/lib/home-discovery-library";
import { expect, it } from "vitest";

it("loads bundled home content without a browser database client", async () => {
  const categories = await loadHomeDiscoveryCategories();
  expect(categories.length).toBeGreaterThan(0);
  const urls = categories.flatMap((category) =>
    category.cases.flatMap((item) => [
      item.coverImageUrl,
      item.authorAvatarUrl,
    ]),
  );
  expect(urls.length).toBeGreaterThan(0);
  expect(urls.every((url) => url.startsWith("/home-seeds/"))).toBe(true);
});

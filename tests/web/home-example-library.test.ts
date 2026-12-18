import { loadHomeExampleCategories } from "@/lib/home-example-library";
import { expect, it } from "vitest";

it("loads bundled home content without a browser database client", async () => {
  const categories = await loadHomeExampleCategories();
  expect(categories.length).toBeGreaterThan(0);
  const urls = categories.flatMap((category) =>
    category.examples.flatMap((item) => item.previewImages),
  );
  expect(urls.length).toBeGreaterThan(0);
  expect(urls.every((url) => url.startsWith("/home-seeds/"))).toBe(true);
});

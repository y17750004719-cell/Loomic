import { describe, expect, it } from "vitest";

import { toHomeAssetUrl } from "../src/lib/home-asset-url";

describe("toHomeAssetUrl", () => {
  it("routes home seeds to bundled static assets", () => {
    expect(
      toHomeAssetUrl(
        "https://storage.example.com/storage/v1/object/public/project-assets/home-seeds/icons/imagen-3.svg",
      ),
    ).toBe("/home-seeds/icons/imagen-3.svg");
  });

  it("leaves non-home assets unchanged", () => {
    const url = "https://cdn.example.com/image.png";
    expect(toHomeAssetUrl(url)).toBe(url);
  });
});

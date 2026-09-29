import { afterEach, describe, expect, it, vi } from "vitest";

import { toHomeAssetUrl } from "../src/lib/home-asset-url";

describe("toHomeAssetUrl", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("routes private project home assets through the server", () => {
    vi.stubEnv("NEXT_PUBLIC_SERVER_BASE_URL", "https://api.loomic.test");

    expect(
      toHomeAssetUrl(
        "https://storage.example.com/storage/v1/object/public/project-assets/home-seeds/icons/imagen-3.svg",
      ),
    ).toBe(
      "https://api.loomic.test/api/home-assets?path=home-seeds%2Ficons%2Fimagen-3.svg",
    );
  });

  it("leaves non-home assets unchanged", () => {
    const url = "https://cdn.example.com/image.png";
    expect(toHomeAssetUrl(url)).toBe(url);
  });
});

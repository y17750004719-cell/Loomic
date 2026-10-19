import { afterEach, expect, it, vi } from "vitest";
import { localMediaUrl } from "../src/lib/local-media-url";

afterEach(() => vi.unstubAllEnvs());

it("uses local asset IDs and migrated Storage paths before an image request starts", () => {
  vi.stubEnv("NEXT_PUBLIC_SERVER_BASE_URL", "http://localhost:3001");
  expect(localMediaUrl("https://old.test/image.png", "asset-1")).toBe(
    "http://localhost:3001/api/uploads/asset-1/file",
  );
  for (const access of ["sign", "public"]) {
    expect(
      localMediaUrl(
        `https://old.test/storage/v1/object/${access}/project-assets/folder/image%20one.png?token=expired`,
      ),
    ).toBe(
      "http://localhost:3001/api/local-files/project-assets/folder/image%20one.png",
    );
  }
  for (const url of [
    "/home-seeds/example.png",
    "data:image/png;base64,aGVsbG8=",
    "https://other.test/image.png",
  ]) {
    expect(localMediaUrl(url)).toBe(url);
  }
});

it("resolves migrated assets without a browser auth-mode flag", () => {
  vi.stubEnv("NEXT_PUBLIC_SERVER_BASE_URL", "http://localhost:3001");
  const url =
    "https://old.test/storage/v1/object/sign/project-assets/image.png?token=value";
  expect(localMediaUrl(url, "asset-1")).toBe(
    "http://localhost:3001/api/uploads/asset-1/file",
  );
});

import { expect, it } from "vitest";
import { imageDownloadFilename } from "../src/lib/image-download-filename";

it("uses the image MIME type to name downloads", () => {
  expect(imageDownloadFilename("animation", "image/gif")).toBe("animation.gif");
  expect(imageDownloadFilename("photo.png", "image/jpeg")).toBe("photo.jpg");
});

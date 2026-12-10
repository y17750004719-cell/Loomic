import { expect, it } from "vitest";
import { imageDownloadFilename } from "../src/lib/image-download-filename";

it("uses the image MIME type to name downloads", () => {
  expect(imageDownloadFilename("animation", "image/gif")).toBe("animation.gif");
  expect(imageDownloadFilename("photo.png", "image/jpeg")).toBe("photo.jpg");
  expect(imageDownloadFilename("layers.PNG", "image/svg+xml")).toBe(
    "layers.svg",
  );
  expect(imageDownloadFilename("layers.SVG", "image/svg+xml")).toBe(
    "layers.svg",
  );
  expect(imageDownloadFilename(undefined, "image/svg+xml")).toBe("image.svg");
  expect(
    imageDownloadFilename("layers.png", "IMAGE/SVG+XML; charset=utf-8"),
  ).toBe("layers.svg");
  expect(imageDownloadFilename("layers.svg", "image/png")).toBe("layers.png");
});

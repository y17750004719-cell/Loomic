export function imageDownloadFilename(
  name: string | undefined,
  mimeType: string,
) {
  const extension =
    mimeType === "image/gif"
      ? "gif"
      : mimeType === "image/webp"
        ? "webp"
        : mimeType === "image/jpeg"
          ? "jpg"
          : "png";
  const stem = (name ?? "image").replace(/\.(?:png|jpe?g|webp|gif)$/i, "");
  return `${stem || "image"}.${extension}`;
}

export function imageDownloadFilename(
  name: string | undefined,
  contentType: string,
) {
  const mimeType = contentType.split(";", 1)[0]?.trim().toLowerCase();
  const extension =
    mimeType === "image/gif"
      ? "gif"
      : mimeType === "image/webp"
        ? "webp"
        : mimeType === "image/jpeg"
          ? "jpg"
          : mimeType === "image/svg+xml"
            ? "svg"
            : "png";
  const stem = (name ?? "image").replace(/\.(?:png|jpe?g|webp|gif|svg)$/i, "");
  return `${stem || "image"}.${extension}`;
}

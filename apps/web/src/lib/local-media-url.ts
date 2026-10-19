import { getServerBaseUrl } from "./env";

export function localMediaUrl(url: string, assetId?: string): string {
  if (assetId)
    return `${getServerBaseUrl()}/api/uploads/${encodeURIComponent(assetId)}/file`;
  try {
    const path = new URL(url).pathname.match(
      /^\/storage\/v1\/object\/(?:sign|public)\/(.+)$/,
    )?.[1];
    if (path) return `${getServerBaseUrl()}/api/local-files/${path}`;
  } catch {
    // Relative and inline URLs already work without remote Storage.
  }
  return url;
}

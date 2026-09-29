import { getServerBaseUrl } from "./env";

const PUBLIC_PROJECT_ASSETS_PREFIX =
  "/storage/v1/object/public/project-assets/";

/** Route legacy home-seed URLs through the server while project-assets is private. */
export function toHomeAssetUrl(value: string): string {
  try {
    const url = new URL(value);
    const marker = url.pathname.indexOf(PUBLIC_PROJECT_ASSETS_PREFIX);
    if (marker < 0) return value;

    const path = decodeURIComponent(
      url.pathname.slice(marker + PUBLIC_PROJECT_ASSETS_PREFIX.length),
    );
    if (!path.startsWith("home-seeds/")) return value;

    return `${getServerBaseUrl()}/api/home-assets?path=${encodeURIComponent(path)}`;
  } catch {
    return value;
  }
}

export function mapHomeAssetUrls(values: string[]): string[] {
  return values.map(toHomeAssetUrl);
}

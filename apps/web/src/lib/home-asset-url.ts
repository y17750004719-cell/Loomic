const PUBLIC_PROJECT_ASSETS_PREFIX =
  "/storage/v1/object/public/project-assets/";

/** Serve bundled home seeds without depending on Supabase Storage. */
export function toHomeAssetUrl(value: string): string {
  try {
    const url = new URL(value);
    const marker = url.pathname.indexOf(PUBLIC_PROJECT_ASSETS_PREFIX);
    if (marker < 0) return value;

    const path = decodeURIComponent(
      url.pathname.slice(marker + PUBLIC_PROJECT_ASSETS_PREFIX.length),
    );
    if (!path.startsWith("home-seeds/")) return value;

    return `/home-seeds/${path.slice("home-seeds/".length)}`;
  } catch {
    return value;
  }
}

export function mapHomeAssetUrls(values: string[]): string[] {
  return values.map(toHomeAssetUrl);
}

/** Read-only access used exclusively by the explicit legacy-data migration. */
export function createLegacyStorage(
  url: string | undefined,
  key: string | undefined,
) {
  if (!url || !key)
    throw new Error("Source storage URL and key are required for migration");
  const baseUrl = url.replace(/\/$/, "");
  const apiKey = key;
  async function request(path: string, options: RequestInit = {}) {
    const response = await fetch(`${baseUrl}/storage/v1/${path}`, {
      ...options,
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...options.headers,
      },
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok)
      throw new Error(`Source storage request failed (${response.status})`);
    return response;
  }
  return {
    storage: {
      async listBuckets() {
        return {
          data: (await (await request("bucket")).json()) as Array<{
            id: string;
          }>,
          error: null,
        };
      },
      from(bucket: string) {
        return {
          async list(
            prefix: string,
            options: {
              limit: number;
              offset: number;
              sortBy: { column: string; order: string };
            },
          ) {
            return {
              data: (await (
                await request(`object/list/${encodeURIComponent(bucket)}`, {
                  method: "POST",
                  body: JSON.stringify({ prefix, ...options }),
                })
              ).json()) as Array<{
                id: string | null;
                name: string;
                metadata?: { size?: number };
              }>,
              error: null,
            };
          },
          async download(path: string) {
            return {
              data: await (
                await request(
                  `object/${[bucket, ...path.split("/")].map(encodeURIComponent).join("/")}`,
                )
              ).blob(),
              error: null,
            };
          },
        };
      },
    },
  };
}

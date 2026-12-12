type ServerApi = typeof import("@/lib/server-api");

export async function mockServerApi<T>(
  load: () => Promise<T>,
  overrides: Partial<Record<keyof ServerApi, unknown>>,
) {
  return { ...(await load()), ...overrides };
}

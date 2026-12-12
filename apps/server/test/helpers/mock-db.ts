import { vi } from "vitest";

export function thenableQuery<T>(read: () => T) {
  return {
    // biome-ignore lint/suspicious/noThenProperty: Repository query builders are awaitable.
    then<TResult = T, TError = never>(
      resolve?: ((value: T) => TResult | PromiseLike<TResult>) | null,
      reject?: ((reason: unknown) => TError | PromiseLike<TError>) | null,
    ) {
      return Promise.resolve().then(read).then(resolve, reject);
    },
  };
}

export function mockDbQuery<T>(result: T, singleError?: Error) {
  const query = {
    ...thenableQuery(() => result),
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    maybeSingle: vi.fn(async () => {
      if (singleError) throw singleError;
      return result;
    }),
  };
  return query;
}

export function mockDbChain<Member extends string>(methods: readonly Member[]) {
  const query = {} as Record<Member, ReturnType<typeof vi.fn>>;
  for (const method of methods) query[method] = vi.fn(() => query);
  return query;
}

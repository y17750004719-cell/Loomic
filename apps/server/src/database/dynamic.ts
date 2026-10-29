/** Minimal query shape for tables that are newer than the generated data schema. */
export type DynamicQueryResult<T = unknown> = {
  data: T;
  error: { message: string; code?: string } | null;
  count?: number | null;
};

export type DynamicQuery<T = unknown> = PromiseLike<DynamicQueryResult<T>> & {
  delete(options?: { count?: "exact" }): DynamicQuery<T>;
  eq(column: string, value: unknown): DynamicQuery<T>;
  in(column: string, values: unknown[]): DynamicQuery<T>;
  insert(values: unknown): DynamicQuery<T>;
  maybeSingle(): DynamicQuery<T>;
  order(column: string, options?: { ascending?: boolean }): DynamicQuery<T>;
  select(columns?: string): DynamicQuery<T>;
  single(): DynamicQuery<T>;
  update(values: unknown): DynamicQuery<T>;
  upsert(
    values: unknown,
    options?: { onConflict?: string; ignoreDuplicates?: boolean },
  ): DynamicQuery<T>;
};

export function dynamicFrom<T = unknown>(
  client: unknown,
  table: string,
): DynamicQuery<T> {
  const dynamicClient = client as {
    from: (tableName: string) => DynamicQuery<T>;
  };
  return dynamicClient.from(table);
}

import {
  REFERENCE_TABLES,
  pruneDeletedCanvasFiles,
  synchronizeAssetReferences,
} from "../features/uploads/asset-reference-service.js";
import { tableRows } from "./file-store.js";
import {
  type FileDatabase,
  type FileState,
  PUBLIC_TABLES,
  type RecordData,
} from "./file-store.js";
import {
  REFERENCES,
  dataError,
  deleteRecords,
  insertRecord,
  isVisibleRecord,
  recordTables,
  validateRecord,
  visibilityTables,
} from "./records.js";
import { sqlField, sqlTable } from "./sqlite-connection.js";

export type QueryResult<T> =
  | { data: T; error: null; count: number | null }
  | { data: null; error: { message: string; code: string }; count: null };
type Join<S extends string> = S extends `${string}project:projects(${string}`
  ? { project: { workspace_id: string } | null }
  : unknown;

/** The existing services share this small, local repository query interface. */
export class FileQuery<Row extends object, Result = Row[]>
  implements PromiseLike<QueryResult<Result>>
{
  private predicates: {
    column: string;
    values: unknown[];
    kind: "eq" | "is" | "in";
  }[] = [];
  private filters: Array<(row: RecordData) => boolean> = [];
  private sorts: Array<{ column: string; ascending: boolean }> = [];
  private start = 0;
  private end = Number.POSITIVE_INFINITY;
  private cardinality: "many" | "one" | "maybe" = "many";
  private columns = "*";
  private action: "read" | "insert" | "upsert" | "update" | "delete" = "read";
  private values: RecordData[] = [];
  private conflict = ["id"];
  private ignoreDuplicates = false;
  private returning = false;
  private pending?: Promise<QueryResult<Result>>;

  constructor(
    private db: FileDatabase,
    private table: string,
    private operation?: (state: FileState) => unknown,
    private operationTables?: string[],
  ) {}

  select<S extends string = "*">(columns?: S, _options?: { count?: "exact" }) {
    this.columns = columns ?? "*";
    this.returning = true;
    return this as unknown as FileQuery<Row & Join<S>, Result>;
  }
  eq(column: string, value: unknown) {
    this.predicates.push({ column, values: [value], kind: "eq" });
    this.filters.push((row) => row[column] === value);
    return this;
  }
  is(column: string, value: unknown) {
    this.predicates.push({ column, values: [value], kind: "is" });
    this.filters.push((row) => (row[column] ?? null) === value);
    return this;
  }
  in(column: string, values: unknown[]) {
    this.predicates.push({ column, values, kind: "in" });
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.sorts.push({ column, ascending: options?.ascending !== false });
    return this;
  }
  limit(count: number) {
    this.end = this.start + count;
    return this;
  }
  range(from: number, to: number) {
    this.start = from;
    this.end = to + 1;
    return this;
  }
  single() {
    this.cardinality = "one";
    return this as unknown as FileQuery<Row, Row>;
  }
  maybeSingle() {
    this.cardinality = "maybe";
    return this as unknown as FileQuery<Row, Row | null>;
  }
  insert(values: RecordData | RecordData[]) {
    this.action = "insert";
    this.values = Array.isArray(values) ? values : [values];
    return this;
  }
  update(values: RecordData) {
    this.action = "update";
    this.values = [values];
    return this;
  }
  delete(_options?: { count?: "exact" }) {
    this.action = "delete";
    return this;
  }
  upsert(
    values: RecordData | RecordData[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean },
  ) {
    this.insert(values);
    this.action = "upsert";
    this.conflict = (options?.onConflict ?? "id")
      .split(",")
      .map((key) => key.trim());
    this.ignoreDuplicates = options?.ignoreDuplicates ?? false;
    return this;
  }

  // biome-ignore lint/suspicious/noThenProperty: implements the PromiseLike query contract
  then<T = QueryResult<Result>, U = never>(
    fulfilled?: ((value: QueryResult<Result>) => T | PromiseLike<T>) | null,
    rejected?: ((reason: unknown) => U | PromiseLike<U>) | null,
  ): PromiseLike<T | U> {
    this.pending ??= this.execute();
    return this.pending.then(fulfilled, rejected);
  }

  private async execute(): Promise<QueryResult<Result>> {
    try {
      if (this.action === "read" && !this.operation) {
        await this.db.ready();
        return this.db.sqlite.transaction(() => {
          const parameters: (string | number | null)[] = [];
          const where = this.predicates
            .map(({ column, values, kind }) => {
              for (const value of values)
                parameters.push(
                  value == null
                    ? null
                    : typeof value === "boolean"
                      ? Number(value)
                      : typeof value === "number"
                        ? value
                        : String(value),
                );
              return kind === "in"
                ? `${sqlField(column)} IN (${values.map(() => "?").join(",")})`
                : `${sqlField(column)} ${kind === "is" ? "IS" : "="} ?`;
            })
            .join(" AND ");
          const visible = (table: string, alias: string, depth = 0): string => {
            const clauses = [
              `(coalesce(${alias}.deleted_at, '')='' OR ${alias}.deleted_at=0)`,
            ];
            if (table === "projects")
              clauses.push(
                `(coalesce(${alias}.archived_at, '')='' OR ${alias}.archived_at=0)`,
              );
            for (const [column, parent] of Object.entries(
              REFERENCES[table] ?? {},
            )) {
              if (!["projects", "canvases", "chat_sessions"].includes(parent))
                continue;
              const next = `parent_${depth}_${column}`;
              clauses.push(
                `NOT EXISTS (SELECT 1 FROM ${sqlTable(parent)} ${next} WHERE ${next}.id=${alias}.${column} AND NOT (${visible(parent, next, depth + 1)}))`,
              );
            }
            return clauses.join(" AND ");
          };
          // Filters, visibility, projection and pagination execute before JSON reaches JS.
          const table = sqlTable(this.table);
          const condition = [where, visible(this.table, table)]
            .filter(Boolean)
            .join(" AND ");
          const state: FileState = {};
          if (this.columns.includes("projects("))
            state.projects = this.db.rows("projects");
          if (this.columns.includes("skills("))
            state.skills = this.db.rows("skills");
          const order = this.sorts
            .flatMap((s) => [
              `${sqlField(s.column)} IS NULL ${s.ascending ? "ASC" : "DESC"}`,
              `${sqlField(s.column)} ${s.ascending ? "ASC" : "DESC"}`,
            ])
            .join(",");
          const fields = this.columns
            .split(/,(?![^()]*\))/)
            .map((c) => c.trim());
          const projected = [
            ...new Set([
              ...fields.filter((f) => !f.includes("(")),
              ...(this.columns.includes("projects(") ? ["project_id"] : []),
              ...(this.columns.includes("skills(") ? ["skill_id"] : []),
            ]),
          ];
          const selected = fields.includes("*")
            ? "data"
            : `json_object(${projected
                .flatMap((field) => {
                  sqlField(field);
                  return [`'${field}'`, `data -> '$.${field}'`];
                })
                .join(",")})`;
          const count = (
            this.db.sqlite
              .prepare(
                `SELECT count(*) AS count FROM ${table} WHERE ${condition}`,
              )
              .get(...parameters) as { count: number }
          ).count;
          const found = this.db.sqlite
            .prepare(
              `SELECT ${selected} AS data FROM ${table} WHERE ${condition} ORDER BY ${order || "rowid"} LIMIT ? OFFSET ?`,
            )
            .all(
              ...parameters,
              Number.isFinite(this.end)
                ? Math.max(0, this.end - this.start)
                : -1,
              this.start,
            ) as { data: string }[];
          const rows = found.map((row) =>
            this.join(state, JSON.parse(row.data)),
          );
          if (
            this.cardinality !== "many" &&
            (rows.length > 1 ||
              (this.cardinality === "one" && rows.length !== 1))
          )
            throw dataError("Expected exactly one matching record", "PGRST116");
          return {
            data: (this.cardinality === "many"
              ? rows
              : (rows[0] ?? null)) as Result,
            count,
            error: null,
          };
        })();
      }
      return await this.db.transaction(
        (state) => {
          const raw = this.operation?.(state);
          if (this.operation && !Array.isArray(raw)) {
            if (
              this.operationTables?.some((table) =>
                REFERENCE_TABLES.includes(table),
              )
            )
              synchronizeAssetReferences(state);
            return { data: raw as Result, count: null, error: null };
          }
          if (!this.operation && !state[this.table])
            throw dataError(`Unknown table: ${this.table}`);
          let rows = (
            this.operation
              ? (raw as RecordData[])
              : tableRows(state, this.table)
          ).filter(
            (row) =>
              (this.operation || isVisibleRecord(state, this.table, row)) &&
              this.filters.every((test) => test(row)),
          );
          if (this.action === "insert" || this.action === "upsert") {
            rows = this.values.map((input) => {
              const previous =
                this.action === "upsert"
                  ? tableRows(state, this.table).find((row) =>
                      this.conflict.every(
                        (key) => input[key] != null && row[key] === input[key],
                      ),
                    )
                  : undefined;
              if (!previous) return insertRecord(state, this.table, input);
              if (!this.ignoreDuplicates) {
                const patch = {
                  ...previous,
                  ...input,
                  updated_at: new Date().toISOString(),
                };
                validateRecord(state, this.table, patch, previous);
                Object.assign(previous, patch);
              }
              return previous;
            });
          } else if (this.action === "update") {
            for (const row of rows) {
              const patch = {
                ...row,
                ...this.values[0],
                updated_at: new Date().toISOString(),
              };
              if (
                this.table === "canvases" &&
                "content" in (this.values[0] ?? {})
              )
                pruneDeletedCanvasFiles(patch, row);
              validateRecord(state, this.table, patch, row);
              Object.assign(row, patch);
            }
          } else if (this.action === "delete")
            deleteRecords(state, this.table, rows);
          if (
            REFERENCE_TABLES.every((table) => state[table]) &&
            ((this.operation &&
              this.operationTables?.some((table) =>
                REFERENCE_TABLES.includes(table),
              )) ||
              (!this.operation &&
                this.action !== "read" &&
                REFERENCE_TABLES.includes(this.table)))
          )
            synchronizeAssetReferences(state);
          const count = rows.length;
          rows = [...rows]
            .sort((a, b) => {
              for (const sort of this.sorts) {
                const left = a[sort.column] as string | number | boolean;
                const right = b[sort.column] as string | number | boolean;
                const comparison =
                  left === right
                    ? 0
                    : left == null
                      ? 1
                      : right == null
                        ? -1
                        : left < right
                          ? -1
                          : 1;
                if (comparison)
                  return sort.ascending ? comparison : -comparison;
              }
              return 0;
            })
            .slice(this.start, this.end)
            .map((row) => this.join(state, row));
          if (
            this.cardinality !== "many" &&
            (rows.length > 1 ||
              (this.cardinality === "one" && rows.length !== 1))
          ) {
            throw dataError("Expected exactly one matching record", "PGRST116");
          }
          const data = this.cardinality === "many" ? rows : (rows[0] ?? null);
          return {
            data: (this.returning || this.action === "read"
              ? data
              : null) as Result,
            count,
            error: null,
          };
        },
        this.action === "read" && !this.operation
          ? [
              this.table,
              ...visibilityTables(this.table),
              ...(this.columns.includes("projects(") ? ["projects"] : []),
              ...(this.columns.includes("skills(") ? ["skills"] : []),
            ]
          : this.operation
            ? [
                ...(this.operationTables ?? PUBLIC_TABLES),
                ...(this.operationTables?.some((table) =>
                  REFERENCE_TABLES.includes(table),
                )
                  ? REFERENCE_TABLES
                  : []),
              ]
            : [
                ...recordTables(this.table, this.action === "delete"),
                ...visibilityTables(this.table),
                ...(REFERENCE_TABLES.includes(this.table)
                  ? REFERENCE_TABLES
                  : []),
              ],
      );
    } catch (error) {
      return {
        data: null,
        count: null,
        error: {
          message: error instanceof Error ? error.message : String(error),
          code: (error as { code?: string }).code ?? "local_storage_error",
        },
      };
    }
  }

  private join(state: FileState, row: RecordData): RecordData {
    const result = { ...row };
    if (this.columns.includes("projects("))
      result.project =
        tableRows(state, "projects").find((p) => p.id === row.project_id) ??
        null;
    if (this.columns.includes("skills(")) {
      const key = this.columns.includes("skill:skills(") ? "skill" : "skills";
      result[key] =
        tableRows(state, "skills").find((s) => s.id === row.skill_id) ?? null;
    }
    if (
      this.columns
        .split(",")
        .map((c) => c.trim())
        .includes("*")
    )
      return result;
    const fields = this.columns.split(/,(?![^()]*\))/).map((c) => c.trim());
    return Object.fromEntries(
      fields.map((field) => {
        const key = field.includes("(")
          ? field.includes(":")
            ? field.split(":")[0]
            : field.split("(")[0]
          : field;
        if (!key) throw new Error("Invalid select field");
        return [key, result[key]];
      }),
    );
  }
}

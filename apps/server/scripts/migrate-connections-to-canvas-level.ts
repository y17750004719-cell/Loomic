import {
  type Json,
  canvasContentSchema,
  elementConnectionSchema,
  getCanvasConnections,
  stripElementConnections,
} from "@loomic/shared";

import { loadServerEnv } from "../src/config/env.js";
import {
  type AdminSupabaseClient,
  createAdminSupabaseClient,
} from "../src/supabase/admin.js";

type CanvasRow = { id: string; content: unknown; version: number };

export type MigrationCounts = {
  migrated: number;
  skipped: number;
  failed: number;
};

export function migrateCanvasContent(content: unknown, rollback = false) {
  if (!content || typeof content !== "object" || Array.isArray(content))
    throw new TypeError("Canvas content must be an object");

  const source = content as Record<string, unknown>;
  if (
    source.elements !== undefined &&
    (!Array.isArray(source.elements) ||
      source.elements.some(
        (element) =>
          !element || typeof element !== "object" || Array.isArray(element),
      ))
  ) {
    throw new TypeError("Canvas elements must be objects");
  }
  if (source.connections !== undefined && !Array.isArray(source.connections))
    throw new TypeError("Canvas connections must be an array");
  const elements = (source.elements ?? []) as Record<string, unknown>[];
  if (rollback) {
    if (!Array.isArray(source.connections)) return null;
    canvasContentSchema.parse(source);
    const connections = source.connections.flatMap((value) => {
      const parsed = elementConnectionSchema.safeParse(value);
      return parsed.success ? [parsed.data] : [];
    });
    const { connections: _connections, ...rolledBack } = source;
    rolledBack.elements = stripElementConnections(elements).map((element) => {
      const outgoing = connections.filter(
        (connection) => connection.fromElementId === element.id,
      );
      if (!outgoing.length) return element;
      const customData =
        element.customData && typeof element.customData === "object"
          ? (element.customData as Record<string, unknown>)
          : {};
      return {
        ...element,
        customData: { ...customData, connections: outgoing },
      };
    });
    return rolledBack;
  }
  const hasLegacyConnections = elements.some((element) => {
    const customData = element.customData;
    return (
      customData !== null &&
      typeof customData === "object" &&
      !Array.isArray(customData) &&
      Object.prototype.hasOwnProperty.call(customData, "connections")
    );
  });
  if (Array.isArray(source.connections) && !hasLegacyConnections) {
    canvasContentSchema.parse(source);
    return null;
  }

  const migrated = {
    ...source,
    elements: stripElementConnections(elements),
    connections: Array.isArray(source.connections)
      ? source.connections
      : getCanvasConnections(elements),
  };
  canvasContentSchema.parse(migrated);
  return migrated;
}

export async function migrateConnections(
  client: Pick<AdminSupabaseClient, "from">,
  options: { canvasId?: string; dryRun?: boolean; rollback?: boolean } = {},
): Promise<MigrationCounts> {
  const counts: MigrationCounts = { migrated: 0, skipped: 0, failed: 0 };
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    let query = client
      .from("canvases")
      .select("id, content, version")
      .not("content", "is", null)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (options.canvasId) query = query.eq("id", options.canvasId);
    const { data, error } = await query;
    if (error) throw error;

    for (const canvas of (data ?? []) as CanvasRow[]) {
      try {
        const migrated = migrateCanvasContent(canvas.content, options.rollback);
        if (!migrated) {
          counts.skipped++;
          console.log(`Canvas ${canvas.id} is already in the requested format`);
          continue;
        }
        if (!options.dryRun) {
          const result = await client
            .from("canvases")
            .update({
              content: migrated as Json,
              version: canvas.version + 1,
              updated_at: new Date().toISOString(),
            })
            .eq("id", canvas.id)
            .eq("version", canvas.version)
            .select("id")
            .maybeSingle();
          if (result.error) throw result.error;
          if (!result.data)
            throw new Error("Canvas changed during migration; rerun migration");
        }
        counts.migrated++;
        console.log(
          `${options.dryRun ? "Would " : ""}${options.rollback ? "roll back" : "migrate"} canvas ${canvas.id}`,
        );
      } catch (error) {
        counts.failed++;
        console.error(`Failed to migrate canvas ${canvas.id}:`, error);
      }
    }
    if (!data || data.length < pageSize) break;
  }
  return counts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = loadServerEnv();
  const client = createAdminSupabaseClient(env);
  const dryRun = process.env.MIGRATE_CONNECTIONS_DRY_RUN === "true";
  const rollback = process.env.MIGRATE_CONNECTIONS_ROLLBACK === "true";
  try {
    const counts = await migrateConnections(client, {
      ...(process.env.CANVAS_ID ? { canvasId: process.env.CANVAS_ID } : {}),
      dryRun,
      rollback,
    });
    console.log(
      JSON.stringify({ status: "complete", dryRun, rollback, ...counts }),
    );
    if (counts.failed > 0) process.exitCode = 1;
  } catch (error) {
    console.error("Connection migration failed:", error);
    process.exitCode = 1;
  }
}

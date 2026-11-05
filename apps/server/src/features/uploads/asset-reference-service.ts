import { randomUUID } from "node:crypto";
import type { FileState, RecordData } from "../../database/file-store.js";

export const DELETION_GRACE_MS = 7 * 86400_000;
export const REFERENCE_TABLES = [
  "projects",
  "canvases",
  "chat_sessions",
  "chat_messages",
  "agent_runs",
  "background_jobs",
  "asset_objects",
  "asset_references",
  "assets",
  "agent_store",
  "checkpoint_assets",
];

export type AssetReferenceType =
  | "canvas"
  | "chat"
  | "agent_run"
  | "job"
  | "project"
  | "agent_store";

function record(value: unknown): RecordData {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordData)
    : {};
}

/** Deleted Excalidraw elements and their stale files map must not retain media. */
export function canvasReferenceContent(canvas: RecordData): unknown {
  const content = record(canvas.content);
  const elements = Array.isArray(content.elements)
    ? content.elements.map(record)
    : [];
  const active = elements.filter((element) => !element.isDeleted);
  const fileIds = new Set(active.map((element) => element.fileId));
  const files = { ...record(content.files), ...record(canvas.recovered_files) };
  return {
    ...content,
    elements: active,
    // Legacy files-only saves are still loadable until their next scene save.
    files: Object.fromEntries(
      Object.entries(files).filter(
        ([id]) => elements.length === 0 || fileIds.has(id),
      ),
    ),
  };
}

export function pruneDeletedCanvasFiles(
  canvas: RecordData,
  previous?: RecordData,
) {
  const content = record(canvas.content);
  const elements = Array.isArray(content.elements)
    ? content.elements.map(record)
    : [];
  const oldElements = record(previous?.content).elements;
  if (!elements.length && (!Array.isArray(oldElements) || !oldElements.length))
    return;
  const fileIds = new Set(
    elements
      .filter((element) => !element.isDeleted)
      .map((element) => element.fileId),
  );
  if (content.files)
    content.files = Object.fromEntries(
      Object.entries(record(content.files)).filter(([id]) => fileIds.has(id)),
    );
  if (canvas.recovered_files)
    canvas.recovered_files = Object.fromEntries(
      Object.entries(record(canvas.recovered_files)).filter(([id]) =>
        fileIds.has(id),
      ),
    );
}

function strings(value: unknown): string[] {
  if (typeof value === "string") {
    if (value.startsWith("data:")) return [];
    try {
      return [value, decodeURIComponent(value)];
    } catch {
      return [value];
    }
  }
  if (Array.isArray(value)) return value.flatMap(strings);
  return Object.values(record(value)).flatMap(strings);
}

export function assetIsMentioned(values: string[], asset: RecordData): boolean {
  const id = String(asset.id);
  const path = String(asset.object_path);
  return values.some(
    (value) =>
      value === id ||
      value === path ||
      value.includes(`oss://${id}`) ||
      value.includes(`/uploads/${id}/`) ||
      value.includes(`${asset.bucket}/${path}`),
  );
}

export type ReferenceDocument = {
  type: AssetReferenceType;
  row: RecordData;
  values: string[];
  projectId?: unknown;
};

export const referenceKey = (type: unknown, id: unknown) =>
  JSON.stringify([type, id]);

export function collectReferenceDocuments(
  state: FileState,
): ReferenceDocument[] {
  const documents: ReferenceDocument[] = [];
  const add = (
    type: AssetReferenceType,
    row: RecordData,
    value: unknown,
    projectId?: unknown,
  ) => {
    documents.push({ type, row, values: strings(value), projectId });
  };
  for (const row of state.canvases ?? [])
    add("canvas", row, canvasReferenceContent(row), row.project_id);
  for (const row of state.chat_messages ?? []) add("chat", row, row);
  for (const row of state.agent_runs ?? []) add("agent_run", row, row);
  for (const row of state.checkpoint_assets ?? [])
    add("agent_run", row, row.values);
  for (const row of state.background_jobs ?? [])
    add("job", row, [row.payload, row.result], row.project_id);
  for (const row of state.agent_store ?? [])
    add(
      "agent_store",
      { ...row, id: JSON.stringify([row.namespace, row.key]) },
      row.value,
    );
  for (const row of state.projects ?? []) {
    if (typeof row.thumbnail_path === "string")
      add("project", row, `oss://project-assets/${row.thumbnail_path}`, row.id);
  }

  return documents;
}

/** Full repair and incremental writes use identical matching/deletion rules. */
export function synchronizeAssetReferences(
  state: FileState,
  now = Date.now(),
  scope?: { documents: ReferenceDocument[]; keys: Set<string> },
) {
  const documents = scope?.documents ?? collectReferenceDocuments(state);
  const assets = state.asset_objects ?? [];
  const paths = new Set(
    assets.map((asset) => `${asset.bucket}/${asset.object_path}`),
  );
  for (const doc of documents) {
    for (const value of doc.values) {
      for (const match of value.matchAll(
        /(?:oss:\/\/|\/api\/local-files\/)(project-assets|chat-attachments)\/([^\s"'<>?#)]+)/g,
      )) {
        const bucket = match[1];
        const objectPath = match[2];
        if (
          !objectPath ||
          objectPath.includes("\\") ||
          objectPath
            .split("/")
            .some((part) => !part || part === "." || part === "..")
        )
          continue;
        const key = `${bucket}/${objectPath}`;
        if (paths.has(key)) continue;
        const project = state.projects?.find((p) => p.id === doc.projectId);
        assets.push({
          id: randomUUID(),
          bucket,
          object_path: objectPath,
          workspace_id: project?.workspace_id ?? objectPath.split("/")[0],
          project_id: project?.id ?? null,
          created_at: new Date(now).toISOString(),
          orphaned_at: null,
          deleted_at: null,
          delete_scheduled_at: null,
        });
        paths.add(key);
      }
    }
  }
  state.asset_objects = assets;
  const previous = new Map(
    (state.asset_references ?? []).map((ref) => [
      JSON.stringify([ref.asset_id, ref.reference_type, ref.reference_id]),
      ref,
    ]),
  );
  const references: RecordData[] = scope
    ? [...previous.values()].filter(
        (ref) =>
          !scope.keys.has(referenceKey(ref.reference_type, ref.reference_id)),
      )
    : [];
  for (const asset of assets) {
    for (const doc of documents) {
      if (!assetIsMentioned(doc.values, asset)) continue;
      const key = JSON.stringify([asset.id, doc.type, doc.row.id]);
      references.push(
        previous.get(key) ?? {
          id: randomUUID(),
          asset_id: asset.id,
          reference_type: doc.type,
          reference_id: doc.row.id,
          created_at: new Date(now).toISOString(),
        },
      );
    }
    const referenced = references.some((ref) => ref.asset_id === asset.id);
    if (referenced) {
      asset.orphaned_at = null;
      asset.deleted_at = null;
      asset.delete_scheduled_at = null;
    } else if (
      [...previous.values()].some((ref) => ref.asset_id === asset.id) &&
      !asset.deleted_at
    ) {
      asset.orphaned_at = new Date(now).toISOString();
      asset.deleted_at = new Date(now).toISOString();
      asset.delete_scheduled_at = new Date(
        now + DELETION_GRACE_MS,
      ).toISOString();
    }
  }
  state.asset_references = references;
  // Retained checkpoints need their asset IDs, not another copy of their messages.
  for (const checkpoint of state.checkpoint_assets ?? []) {
    if (scope && !scope.keys.has(referenceKey("agent_run", checkpoint.id)))
      continue;
    checkpoint.values = references
      .filter(
        (ref) =>
          ref.reference_type === "agent_run" &&
          ref.reference_id === checkpoint.id,
      )
      .map((ref) => ref.asset_id);
  }
}

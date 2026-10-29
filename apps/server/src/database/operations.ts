import {
  LOCAL_USER_EMAIL,
  LOCAL_USER_ID,
  LOCAL_USER_NAME,
  LOCAL_WORKSPACE_ID,
} from "@loomic/shared";
import { tableRows } from "./file-store.js";
import type { FileState, RecordData } from "./file-store.js";
import { dataError, insertRecord } from "./records.js";

export function bootstrapViewer(state: FileState) {
  const profile =
    tableRows(state, "profiles").find((p) => p.id === LOCAL_USER_ID) ??
    insertRecord(state, "profiles", {
      id: LOCAL_USER_ID,
      email: LOCAL_USER_EMAIL,
      display_name: LOCAL_USER_NAME,
    });
  const workspace =
    tableRows(state, "workspaces").find((w) => w.id === LOCAL_WORKSPACE_ID) ??
    insertRecord(state, "workspaces", {
      id: LOCAL_WORKSPACE_ID,
      name: "My Workspace",
      owner_user_id: LOCAL_USER_ID,
      type: "personal",
    });
  return {
    profile: {
      id: profile.id,
      email: profile.email,
      displayName: profile.display_name,
      avatarUrl: profile.avatar_url,
    },
    workspace: {
      id: workspace.id,
      name: workspace.name,
      type: workspace.type,
      ownerUserId: workspace.owner_user_id,
    },
    membership: {
      userId: LOCAL_USER_ID,
      workspaceId: LOCAL_WORKSPACE_ID,
      role: "owner",
    },
  };
}

export function enqueue(
  state: FileState,
  queue: string,
  message: RecordData,
  delay = 0,
) {
  const msgId = Math.max(
    Date.now() * 1000,
    ...tableRows(state, "queue_messages").map((m) => Number(m.msg_id) + 1),
  );
  const now = new Date().toISOString();
  tableRows(state, "queue_messages").push({
    msg_id: msgId,
    queue,
    read_ct: 0,
    enqueued_at: now,
    vt: new Date(Date.now() + delay * 1000).toISOString(),
    message,
  });
  return msgId;
}

export function runOperation(
  state: FileState,
  name: string,
  args: RecordData = {},
): unknown {
  if (name === "bootstrap_local_viewer") return bootstrapViewer(state);
  if (name === "create_project_with_canvas_local") {
    if (
      args.p_user_id !== LOCAL_USER_ID ||
      args.p_workspace_id !== LOCAL_WORKSPACE_ID
    )
      throw dataError("Expected the local user and workspace", "42501");
    const project = insertRecord(state, "projects", {
      workspace_id: args.p_workspace_id,
      created_by: args.p_user_id,
      name: args.p_name,
      slug: args.p_slug,
      description: args.p_description || null,
    });
    const canvas = insertRecord(state, "canvases", {
      project_id: project.id,
      created_by: args.p_user_id,
      name: args.p_canvas_name ?? "Main Canvas",
      is_primary: true,
    });
    return { project, canvas };
  }
  if (name === "create_job_and_enqueue") {
    if (
      args.p_created_by !== LOCAL_USER_ID ||
      args.p_workspace_id !== LOCAL_WORKSPACE_ID
    )
      throw dataError("Expected the local user and workspace", "42501");
    const queues: Record<string, string> = {
      image_generation: "image_generation_jobs",
      video_generation: "video_generation_jobs",
    };
    if (queues[String(args.p_job_type)] !== args.p_queue_name)
      throw dataError("Queue does not match job type");
    const project = tableRows(state, "projects").find(
      (p) => p.id === args.p_project_id,
    );
    const canvas = tableRows(state, "canvases").find(
      (c) => c.id === args.p_canvas_id,
    );
    const session = tableRows(state, "chat_sessions").find(
      (s) => s.id === args.p_session_id,
    );
    if (
      args.p_project_id &&
      (!project || project.workspace_id !== args.p_workspace_id)
    )
      throw dataError("Invalid project");
    if (
      args.p_canvas_id &&
      (!canvas ||
        (args.p_project_id && canvas.project_id !== args.p_project_id))
    )
      throw dataError("Invalid canvas");
    if (
      args.p_session_id &&
      (!session || (args.p_canvas_id && session.canvas_id !== args.p_canvas_id))
    )
      throw dataError("Invalid session");
    const input = Object.fromEntries(
      Object.entries(args).map(([key, value]) => [
        key.replace(/^p_/, ""),
        value,
      ]),
    );
    const job = insertRecord(state, "background_jobs", input);
    enqueue(state, String(args.p_queue_name), {
      job_id: job.id,
      job_type: job.job_type,
      workspace_id: job.workspace_id,
      canvas_id: job.canvas_id,
      session_id: job.session_id,
    });
    return [job];
  }
  if (name === "increment_job_attempt") {
    const job = tableRows(state, "background_jobs").find(
      (j) => j.id === args.p_job_id,
    );
    if (!job) throw dataError("Job not found");
    job.attempt_count = Number(job.attempt_count) + 1;
    job.updated_at = new Date().toISOString();
    return [
      { attempt_count: job.attempt_count, max_attempts: job.max_attempts },
    ];
  }
  if (name === "get_project_asset_cleanup_candidates")
    return projectCleanupCandidates(state, String(args.p_project_id));
  if (name === "cleanup_orphaned_canvas_assets")
    return orphanedCandidates(state);
  throw dataError(`Unknown local operation: ${name}`);
}

function referenceDocuments(
  state: FileState,
  excludeProject?: string,
): string[] {
  return [
    ...tableRows(state, "canvases")
      .filter((c) => c.project_id !== excludeProject)
      .flatMap((c) => [c.content, c.recovered_files]),
    ...tableRows(state, "chat_messages").flatMap((m) => [
      m.content,
      m.content_blocks,
      m.tool_activities,
    ]),
  ]
    .filter((value) => value != null)
    .map((value) =>
      typeof value === "string" ? value : JSON.stringify(value),
    );
}

function isReferenced(documents: string[], asset: RecordData) {
  return documents.some((doc) =>
    [asset.id ?? asset.asset_id, asset.object_path].some(
      (key) => typeof key === "string" && key.length > 0 && doc.includes(key),
    ),
  );
}

function projectCleanupCandidates(state: FileState, projectId: string) {
  const project = tableRows(state, "projects").find(
    (p) => p.id === projectId && p.archived_at,
  );
  if (!project) return [];
  const canvases = tableRows(state, "canvases").filter(
    (c) => c.project_id === projectId,
  );
  const docs = canvases.flatMap((c) => [
    JSON.stringify(c.content),
    JSON.stringify(c.recovered_files),
  ]);
  const candidates = new Map<string, RecordData>();
  for (const asset of tableRows(state, "asset_objects")) {
    if (
      asset.bucket !== "project-assets" ||
      asset.workspace_id !== project.workspace_id
    )
      continue;
    if (
      asset.project_id === projectId ||
      isReferenced(docs, asset) ||
      canvases.some((c) =>
        String(asset.object_path).includes(`/canvas-files/${c.id}/`),
      )
    ) {
      candidates.set(String(asset.object_path), {
        bucket: asset.bucket,
        object_path: asset.object_path,
        asset_id: asset.id,
      });
    }
  }
  for (const canvas of canvases) {
    const content = canvas.content as {
      files?: Record<string, { dataURL?: string }>;
    } | null;
    const files = {
      ...content?.files,
      ...(canvas.recovered_files as Record<string, { dataURL?: string }>),
    };
    for (const file of Object.values(files)) {
      if (
        !file.dataURL?.startsWith(
          `oss://project-assets/${project.workspace_id}/canvas-files/`,
        )
      )
        continue;
      const path = file.dataURL.slice("oss://project-assets/".length);
      if (!candidates.has(path))
        candidates.set(path, {
          bucket: "project-assets",
          object_path: path,
          asset_id: null,
        });
    }
  }
  const references = referenceDocuments(state, projectId);
  return [...candidates.values()].map((asset) => ({
    ...asset,
    referenced:
      isReferenced(references, asset) ||
      tableRows(state, "asset_objects").some(
        (a) =>
          a.id === asset.asset_id &&
          a.project_id !== projectId &&
          tableRows(state, "projects").some(
            (p) => p.id === a.project_id && !p.archived_at,
          ),
      ),
  }));
}

function orphanedCandidates(state: FileState) {
  const references = referenceDocuments(state);
  const now = Date.now();
  const result: RecordData[] = [];
  for (const asset of tableRows(state, "asset_objects")) {
    if (asset.bucket !== "project-assets") continue;
    const retained = tableRows(state, "projects").filter((p) => !p.archived_at);
    const protectedAsset =
      isReferenced(references, asset) ||
      retained.some((p) => p.id === asset.project_id) ||
      tableRows(state, "canvases").some(
        (c) =>
          retained.some(
            (p) =>
              p.id === c.project_id && p.workspace_id === asset.workspace_id,
          ) &&
          String(asset.object_path).startsWith(
            `${asset.workspace_id}/canvas-files/${c.id}/`,
          ),
      );
    if (protectedAsset) {
      asset.orphaned_at = null;
      continue;
    }
    if (!String(asset.object_path).includes("/canvas-files/")) continue;
    if (
      asset.orphaned_at &&
      Date.parse(String(asset.orphaned_at)) < now - 7 * 86400_000
    ) {
      result.push({
        bucket: asset.bucket,
        object_path: asset.object_path,
        asset_id: asset.id,
      });
    } else if (
      !asset.orphaned_at &&
      Date.parse(String(asset.created_at)) < now - 30 * 86400_000
    ) {
      asset.orphaned_at = new Date(now).toISOString();
    }
  }
  return result;
}

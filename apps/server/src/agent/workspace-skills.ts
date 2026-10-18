import { dynamicFrom } from "../supabase/dynamic.js";
import type { UserSupabaseClient } from "../supabase/user.js";
import { structuredLogger } from "../utils/structured-logger.js";

/**
 * A file bundled with a skill (scripts/, references/, assets/).
 */
export interface SkillFileEntry {
  /** Relative path, e.g. "scripts/analyze.py" */
  path: string;
  /** Raw file content */
  content: string;
}

/**
 * Metadata for a workspace skill loaded from the database.
 * Compatible with the deepagents SkillsMiddleware SkillMetadata shape.
 */
export interface WorkspaceSkillEntry {
  /** Skill slug (used as directory name in virtual path) */
  name: string;
  /** Human-readable description for the system prompt */
  description: string;
  /** Virtual path where the agent can read_file the full SKILL.md content */
  path: string;
  /** Raw SKILL.md content stored in the database */
  content: string;
  /** Associated files (scripts, references, assets) */
  files: SkillFileEntry[];
}

type WorkspaceSkillRow = {
  skill: {
    id: string;
    slug: string;
    name: string;
    description: string;
    skill_content: string | null;
    metadata: Record<string, unknown> | null;
  } | null;
};

type SkillFileRow = {
  skill_id: string;
  file_path: string;
  content: string;
};

/**
 * Load enabled skills (both system and user-created) for a given canvas.
 *
 * Resolves the canvas → project → workspace chain, then fetches all
 * skills installed and enabled in that workspace. Only skills with
 * non-empty `skill_content` are returned.
 */
export async function loadWorkspaceSkills(
  userClient: UserSupabaseClient,
  canvasId: string,
): Promise<WorkspaceSkillEntry[]> {
  // Step 1: Resolve canvas → project → workspace
  const workspaceId = await resolveWorkspaceId(userClient, canvasId);
  if (!workspaceId) return [];

  // Step 2: Query enabled workspace skills with full skill data
  // These tables are newer than the generated Supabase schema. Keep the
  // dynamic query isolated and validate its result before mapping it.
  const { data: rawRows, error } = await dynamicFrom<WorkspaceSkillRow[]>(
    userClient,
    "workspace_skills",
  )
    .select(
      "skill:skills(id, slug, name, description, skill_content, metadata)",
    )
    .eq("workspace_id", workspaceId)
    .eq("enabled", true);

  if (error || !Array.isArray(rawRows) || rawRows.length === 0) return [];
  const rows = rawRows.filter(isWorkspaceSkillRow);
  if (rows.length === 0) return [];

  // Step 3: Batch-load associated files for all enabled skills
  const skillIds = rows
    .map((r) => r.skill?.id)
    .filter((id: unknown): id is string => typeof id === "string");

  const filesBySkillId = new Map<string, SkillFileEntry[]>();
  if (skillIds.length > 0) {
    const { data: rawFileRows } = await dynamicFrom<SkillFileRow[]>(
      userClient,
      "skill_files",
    )
      .select("skill_id, file_path, content")
      .in("skill_id", skillIds);

    if (Array.isArray(rawFileRows)) {
      for (const fr of rawFileRows.filter(isSkillFileRow)) {
        const existing = filesBySkillId.get(fr.skill_id) ?? [];
        existing.push({ path: fr.file_path, content: fr.content });
        filesBySkillId.set(fr.skill_id, existing);
      }
    }
  }

  // Step 4: Map to WorkspaceSkillEntry, filtering out skills without DB content
  return rows
    .map((row) => {
      const skill = row.skill;
      if (!skill?.skill_content) {
        if (skill?.slug) {
          structuredLogger.warn("workspace_skill_empty_content", {
            slug: skill.slug,
          });
        }
        return null;
      }
      const slug = skill.slug;
      return {
        name: slug,
        description: skill.description,
        path: `/workspace-skills/${slug}/SKILL.md`,
        content: skill.skill_content,
        files: filesBySkillId.get(skill.id) ?? [],
      };
    })
    .filter((entry): entry is WorkspaceSkillEntry => entry !== null);
}

function isWorkspaceSkillRow(value: unknown): value is WorkspaceSkillRow {
  if (typeof value !== "object" || value === null || !("skill" in value)) {
    return false;
  }
  const skill = (value as { skill: unknown }).skill;
  return (
    skill === null ||
    (isRecord(skill) &&
      typeof skill.id === "string" &&
      typeof skill.slug === "string" &&
      typeof skill.name === "string" &&
      typeof skill.description === "string" &&
      (typeof skill.skill_content === "string" || skill.skill_content === null))
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isSkillFileRow(value: unknown): value is SkillFileRow {
  if (typeof value !== "object" || value === null) return false;
  return (
    "skill_id" in value &&
    typeof value.skill_id === "string" &&
    "file_path" in value &&
    typeof value.file_path === "string" &&
    "content" in value &&
    typeof value.content === "string"
  );
}

/**
 * Resolve canvas ID → workspace ID via the canvas → project join.
 */
async function resolveWorkspaceId(
  client: UserSupabaseClient,
  canvasId: string,
): Promise<string | null> {
  // Try joined query first (single round-trip)
  try {
    const { data } = await client
      .from("canvases")
      .select("project:projects(workspace_id)")
      .eq("id", canvasId)
      .maybeSingle();

    const project = data?.project as { workspace_id?: string } | null;
    if (project?.workspace_id) return project.workspace_id;
  } catch {
    // FK may not be exposed via PostgREST — fall back to two-step
  }

  // Two-step fallback
  try {
    const { data: canvas } = await client
      .from("canvases")
      .select("project_id")
      .eq("id", canvasId)
      .maybeSingle();

    if (!canvas?.project_id) return null;

    const { data: project } = await client
      .from("projects")
      .select("workspace_id")
      .eq("id", canvas.project_id)
      .maybeSingle();

    return (project?.workspace_id as string) ?? null;
  } catch {
    return null;
  }
}

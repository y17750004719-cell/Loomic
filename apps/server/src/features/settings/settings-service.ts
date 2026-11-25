import { workflowActionsSchema } from "@loomic/shared";
import type {
  Json,
  WorkflowActions,
  WorkspaceSettings,
  WorkspaceSettingsUpdateRequest,
} from "@loomic/shared";

import type { AuthenticatedUser, LocalClient } from "../../database/user.js";

const FALLBACK_MODEL = "change2pro/responses:gpt-6-sol";
const LEGACY_DEFAULT_MODEL = "change2pro/responses:gpt-6-astra";

function normalizeDefaultModel(
  model: string | null | undefined,
  fallback: string,
): string {
  if (!model) return fallback;
  return model === LEGACY_DEFAULT_MODEL ? fallback : model;
}

export class SettingsServiceError extends Error {
  readonly statusCode: number;
  readonly code:
    | "settings_not_found"
    | "settings_read_failed"
    | "settings_update_failed";

  constructor(
    code:
      | "settings_not_found"
      | "settings_read_failed"
      | "settings_update_failed",
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type SettingsService = {
  getWorkspaceSettings(
    user: AuthenticatedUser,
    workspaceId: string,
  ): Promise<WorkspaceSettings>;
  updateWorkspaceSettings(
    user: AuthenticatedUser,
    workspaceId: string,
    settings: WorkspaceSettingsUpdateRequest,
  ): Promise<WorkspaceSettings>;
};

export function createSettingsService(options: {
  createUserClient: (accessToken: string) => LocalClient;
  /** Override the fallback model when no workspace setting exists. */
  defaultModel?: string;
}): SettingsService {
  const defaultModel = options.defaultModel ?? FALLBACK_MODEL;

  async function getWorkspaceSettings(
    user: AuthenticatedUser,
    workspaceId: string,
  ) {
    const client = options.createUserClient(user.accessToken);
    const readError = () =>
      new SettingsServiceError(
        "settings_read_failed",
        "Unable to load workspace settings.",
        500,
      );
    const read = () =>
      client
        .from("workspace_settings")
        .select("default_model, image_actions")
        .eq("workspace_id", workspaceId)
        .maybeSingle();
    const { data, error } = await read();
    if (error) throw readError();
    let row = data;
    if (row?.image_actions == null) {
      const { data: projects, error: projectError } = await client
        .from("projects")
        .select("id")
        .eq("workspace_id", workspaceId);
      if (projectError) throw readError();
      const actions: WorkflowActions = {};
      if (projects.length) {
        const { data: canvases, error: canvasError } = await client
          .from("canvases")
          .select("content")
          .in(
            "project_id",
            projects.map(({ id }) => id),
          )
          .eq("canvas_type", "workflow")
          .order("updated_at", { ascending: false })
          .order("id");
        if (canvasError) throw readError();
        for (const { content } of canvases) {
          if (!content || typeof content !== "object" || Array.isArray(content))
            continue;
          const legacy = content.actions;
          if (!legacy || typeof legacy !== "object" || Array.isArray(legacy))
            continue;
          actions.cutout ??= workflowActionsSchema.shape.cutout.safeParse(
            legacy.cutout,
          ).data;
          actions.erase ??= workflowActionsSchema.shape.erase.safeParse(
            legacy.erase,
          ).data;
          actions.repaint ??= workflowActionsSchema.shape.repaint.safeParse(
            legacy.repaint,
          ).data;
          if (actions.cutout && actions.erase && actions.repaint) break;
        }
      }
      const image_actions = JSON.parse(JSON.stringify(actions)) as Json;
      // Conditional writes keep concurrent reads from replacing an explicit save or clear.
      const written = row
        ? await client
            .from("workspace_settings")
            .update({ image_actions })
            .eq("workspace_id", workspaceId)
            .is("image_actions", null)
        : await client.from("workspace_settings").upsert(
            {
              workspace_id: workspaceId,
              default_model: defaultModel,
              image_actions,
            },
            { onConflict: "workspace_id", ignoreDuplicates: true },
          );
      if (written.error) throw readError();
      const current = await read();
      if (current.error || !current.data) throw readError();
      row = current.data;
    }
    return {
      defaultModel: normalizeDefaultModel(row?.default_model, defaultModel),
      imageActions: workflowActionsSchema.parse(row?.image_actions ?? {}),
    };
  }

  return {
    getWorkspaceSettings,
    async updateWorkspaceSettings(user, workspaceId, settings) {
      await getWorkspaceSettings(user, workspaceId);
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("workspace_settings")
        .update({
          ...(settings.defaultModel !== undefined
            ? { default_model: settings.defaultModel }
            : {}),
          ...(settings.imageActions !== undefined
            ? { image_actions: settings.imageActions }
            : {}),
        })
        .eq("workspace_id", workspaceId)
        .select("default_model, image_actions")
        .single();
      if (error) {
        throw new SettingsServiceError(
          "settings_update_failed",
          "Unable to update workspace settings.",
          500,
        );
      }
      return {
        defaultModel: normalizeDefaultModel(data.default_model, defaultModel),
        imageActions: workflowActionsSchema.parse(data.image_actions ?? {}),
      };
    },
  };
}

import type {
  ActivityMeta,
  ChatMessage,
  ChatMessageCreateRequest,
  ChatSessionSummary,
  ContentBlock,
  Json,
  SessionStats,
} from "@loomic/shared";
import { activityMetaSchema } from "@loomic/shared";

import type { AuthenticatedUser, LocalClient } from "../../database/user.js";
import { aggregateSessionStats } from "../agent-runs/session-stats.js";
import { DeletionError, createTrashService } from "../cleanup/trash-service.js";
import { reconcileImageJobBlocks } from "../jobs/image-job-results.js";
import type { ThreadService } from "./thread-service.js";

export class ChatServiceError extends Error {
  readonly statusCode: number;
  readonly code: "chat_error" | "session_not_found";

  constructor(
    code: "chat_error" | "session_not_found",
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type ChatService = {
  listSessions(
    user: AuthenticatedUser,
    canvasId: string,
  ): Promise<ChatSessionSummary[]>;
  createSession(
    user: AuthenticatedUser,
    canvasId: string,
    title?: string,
  ): Promise<ChatSessionSummary>;
  updateSessionTitle(
    user: AuthenticatedUser,
    sessionId: string,
    title: string,
  ): Promise<void>;
  deleteSession(user: AuthenticatedUser, sessionId: string): Promise<void>;
  listMessages(
    user: AuthenticatedUser,
    sessionId: string,
  ): Promise<ChatMessage[]>;
  getSessionStats(
    user: AuthenticatedUser,
    sessionId: string,
  ): Promise<SessionStats>;
  createMessage(
    user: AuthenticatedUser,
    sessionId: string,
    input: ChatMessageCreateRequest & { activityMeta?: ActivityMeta },
  ): Promise<ChatMessage>;
};

export function createChatService(options: {
  createUserClient: (accessToken: string) => LocalClient;
  getSessionStats?: (sessionId: string) => Promise<SessionStats>;
  threadService: Pick<ThreadService, "createThreadId">;
}): ChatService {
  return {
    async getSessionStats(user, sessionId) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("chat_sessions")
        .select("id")
        .eq("id", sessionId)
        .single();
      if (error || !data)
        throw new ChatServiceError(
          "session_not_found",
          "Session not found.",
          404,
        );
      if (options.getSessionStats) return options.getSessionStats(sessionId);
      const { data: runs, error: runsError } = await client
        .from("agent_runs")
        .select("completed_at, created_at, performance, status, usage")
        .eq("session_id", sessionId);
      if (runsError)
        throw new ChatServiceError(
          "chat_error",
          "Failed to read session statistics.",
          500,
        );
      return aggregateSessionStats(sessionId, runs ?? []);
    },
    async listSessions(user, canvasId) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("chat_sessions")
        .select("id, title, updated_at")
        .eq("canvas_id", canvasId)
        .order("updated_at", { ascending: false });

      if (error) {
        throw new ChatServiceError(
          "chat_error",
          "Failed to list sessions.",
          500,
        );
      }

      return (data ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        updatedAt: row.updated_at,
      }));
    },

    async createSession(user, canvasId, title) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("chat_sessions")
        .insert({
          canvas_id: canvasId,
          created_by: user.id,
          thread_id: options.threadService.createThreadId(),
          ...(title ? { title } : {}),
        })
        .select("id, title, updated_at")
        .single();

      if (error || !data) {
        throw new ChatServiceError(
          "chat_error",
          "Failed to create session.",
          500,
        );
      }

      return {
        id: data.id,
        title: data.title,
        updatedAt: data.updated_at,
      };
    },

    async updateSessionTitle(user, sessionId, title) {
      const client = options.createUserClient(user.accessToken);
      const { error } = await client
        .from("chat_sessions")
        .update({ title })
        .eq("id", sessionId);

      if (error) {
        throw new ChatServiceError(
          "chat_error",
          "Failed to update session title.",
          500,
        );
      }
    },

    async deleteSession(user, sessionId) {
      const client = options.createUserClient(user.accessToken);
      try {
        await createTrashService(client).delete("chat_sessions", sessionId);
      } catch (error) {
        throw new ChatServiceError(
          error instanceof DeletionError && error.statusCode === 404
            ? "session_not_found"
            : "chat_error",
          error instanceof DeletionError
            ? error.message
            : "Failed to delete session.",
          error instanceof DeletionError ? error.statusCode : 500,
        );
      }
    },

    async listMessages(user, sessionId) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("chat_messages")
        .select("id, role, content, content_blocks, created_at, activity_meta")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: true });

      if (error) {
        throw new ChatServiceError(
          "chat_error",
          "Failed to list messages.",
          500,
        );
      }

      const { data: jobRows, error: jobError } = await client
        .from("background_jobs")
        .select(
          "id, job_type, status, result, error_code, error_message, attempt_count, max_attempts",
        )
        .eq("session_id", sessionId);
      if (jobError) {
        throw new ChatServiceError(
          "chat_error",
          "Failed to synchronize image job status.",
          500,
        );
      }
      const imageJobs = new Map(
        (jobRows ?? []).map((job) => [
          job.id,
          job as unknown as Record<string, unknown>,
        ]),
      );

      return (data ?? []).map((row) => {
        const contentBlocks = row.content_blocks as ContentBlock[] | null;
        const activity = activityMetaSchema.safeParse(row.activity_meta);
        return {
          id: row.id,
          role: row.role as "user" | "assistant",
          content: row.content,
          contentBlocks: reconcileImageJobBlocks(contentBlocks, imageJobs),
          createdAt: row.created_at,
          ...(activity.success ? { activityMeta: activity.data } : {}),
        };
      });
    },

    async createMessage(user, sessionId, input) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("chat_messages")
        .insert({
          session_id: sessionId,
          role: input.role,
          content: input.content,
          ...(input.activityMeta
            ? { activity_meta: input.activityMeta as Json }
            : {}),
          content_blocks: (input.contentBlocks ??
            (input.content
              ? [{ type: "text", text: input.content }]
              : [])) as unknown as Json,
        })
        .select("id, role, content, content_blocks, created_at, activity_meta")
        .single();

      if (error || !data) {
        throw new ChatServiceError(
          "chat_error",
          "Failed to save message.",
          500,
        );
      }

      // Touch session updated_at
      await client
        .from("chat_sessions")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", sessionId);

      return {
        id: data.id,
        role: data.role as "user" | "assistant",
        content: data.content,
        contentBlocks: data.content_blocks as ContentBlock[] | null,
        createdAt: data.created_at,
        ...(input.activityMeta ? { activityMeta: input.activityMeta } : {}),
      };
    },
  };
}

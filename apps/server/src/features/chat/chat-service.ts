import type {
  ChatMessage,
  ChatMessageCreateRequest,
  ChatSessionSummary,
  ContentBlock,
  Json,
  SessionStats,
} from "@loomic/shared";

import type { AuthenticatedUser, LocalClient } from "../../database/user.js";
import { aggregateSessionStats } from "../agent-runs/session-stats.js";
import { DeletionError, createTrashService } from "../cleanup/trash-service.js";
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
    input: ChatMessageCreateRequest,
  ): Promise<ChatMessage>;
};

/**
 * Synthesize content blocks from legacy `content` + `tool_activities` columns.
 * Produces the same ordering the old client saw: text first, then tool blocks.
 */
function synthesizeLegacyBlocks(
  content: string | null,
  toolActivities: unknown[] | null,
): ContentBlock[] | null {
  const blocks: ContentBlock[] = [];
  if (content) {
    blocks.push({ type: "text", text: content });
  }
  if (toolActivities && Array.isArray(toolActivities)) {
    for (const t of toolActivities) {
      blocks.push({
        type: "tool",
        ...(t as Omit<ContentBlock & { type: "tool" }, "type">),
      });
    }
  }
  return blocks.length > 0 ? blocks : null;
}

function reconcileImageJobBlocks(
  blocks: ContentBlock[] | null,
  jobs: Map<string, Record<string, unknown>>,
): ContentBlock[] | null {
  if (!blocks) return null;
  return blocks.map((block) => {
    if (block.type !== "tool" || typeof block.output?.jobId !== "string")
      return block;
    const job = jobs.get(block.output.jobId);
    if (!job) return block;

    const output = { ...block.output, jobStatus: job.status };
    if (job.status === "succeeded") {
      const result =
        typeof job.result === "object" && job.result !== null
          ? (job.result as Record<string, unknown>)
          : {};
      return {
        ...block,
        status: "completed",
        output: {
          ...output,
          error: undefined,
          errorCode: undefined,
          success: true,
          jobPending: false,
          ...(typeof result.asset_id === "string"
            ? { assetId: result.asset_id }
            : {}),
          ...(typeof result.signed_url === "string"
            ? { imageUrl: result.signed_url }
            : {}),
          ...(typeof result.mime_type === "string"
            ? { mimeType: result.mime_type }
            : {}),
          ...(typeof result.width === "number" ? { width: result.width } : {}),
          ...(typeof result.height === "number"
            ? { height: result.height }
            : {}),
        },
        outputSummary: "生成完成",
      };
    }

    if (["failed", "dead_letter", "canceled"].includes(String(job.status))) {
      const error =
        typeof job.error_message === "string"
          ? job.error_message
          : job.status === "canceled"
            ? "生成任务已取消。"
            : "生成失败，请重试。";
      return {
        ...block,
        status: "completed",
        output: {
          ...output,
          error,
          errorCode: job.error_code,
          success: false,
          jobPending: false,
        },
        outputSummary: `生成失败：${error}`,
      };
    }

    return {
      ...block,
      status: "completed",
      output: {
        ...output,
        error: undefined,
        errorCode: undefined,
        success: undefined,
        jobPending: true,
      },
      outputSummary: "后台仍在生成，正在同步结果...",
    };
  });
}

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
        .select(
          "id, role, content, tool_activities, content_blocks, created_at",
        )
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
        .select("id, status, result, error_code, error_message")
        .eq("session_id", sessionId)
        .eq("job_type", "image_generation");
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

      const rows = (data ?? []).map((row) => {
        const contentBlocks =
          Array.isArray(row.content_blocks) && row.content_blocks.length > 0
            ? (row.content_blocks as ContentBlock[])
            : synthesizeLegacyBlocks(
                row.content,
                row.tool_activities as unknown[] | null,
              );

        return {
          id: row.id,
          role: row.role as "user" | "assistant",
          content: row.content,
          toolActivities: row.tool_activities as ChatMessage["toolActivities"],
          contentBlocks: reconcileImageJobBlocks(contentBlocks, imageJobs),
          createdAt: row.created_at,
        };
      });

      // Deduplicate consecutive messages with same role + content
      // (caused by dual client+server save in earlier versions)
      return rows.filter((msg, i) => {
        const previous = rows[i - 1];
        return (
          !previous ||
          msg.role !== previous.role ||
          msg.content !== previous.content
        );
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
          ...(input.toolActivities
            ? { tool_activities: input.toolActivities as unknown as Json }
            : {}),
          ...(input.contentBlocks
            ? { content_blocks: input.contentBlocks as unknown as Json }
            : {}),
        })
        .select(
          "id, role, content, tool_activities, content_blocks, created_at",
        )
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

      const contentBlocks =
        Array.isArray(data.content_blocks) && data.content_blocks.length > 0
          ? (data.content_blocks as ContentBlock[])
          : synthesizeLegacyBlocks(
              data.content,
              data.tool_activities as unknown[] | null,
            );

      return {
        id: data.id,
        role: data.role as "user" | "assistant",
        content: data.content,
        toolActivities: data.tool_activities as ChatMessage["toolActivities"],
        contentBlocks,
        createdAt: data.created_at,
      };
    },
  };
}

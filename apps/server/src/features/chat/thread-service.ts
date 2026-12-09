import { randomUUID } from "node:crypto";

import type { AuthenticatedUser, LocalClient } from "../../database/user.js";

export class ThreadServiceError extends Error {
  readonly statusCode: number;
  readonly code: "session_not_found";

  constructor(message: string, statusCode: number) {
    super(message);
    this.code = "session_not_found";
    this.statusCode = statusCode;
  }
}

export type SessionThreadBinding = {
  canvasId: string;
  sessionId: string;
  threadId: string;
};

export type ThreadService = {
  createThreadId(): string;
  resolveOwnedSessionThread(
    user: AuthenticatedUser,
    sessionId: string,
  ): Promise<SessionThreadBinding>;
};

export function createThreadService(options: {
  createUserClient: (accessToken: string) => LocalClient;
  threadIdFactory?: () => string;
}): ThreadService {
  const threadIdFactory =
    options.threadIdFactory ?? (() => `thread_${randomUUID()}`);

  return {
    createThreadId() {
      return threadIdFactory();
    },

    async resolveOwnedSessionThread(user, sessionId) {
      const client = options.createUserClient(user.accessToken);
      const { data, error } = await client
        .from("chat_sessions")
        .select("id, canvas_id, thread_id")
        .eq("id", sessionId)
        .single();

      if (error || !data) {
        throw new ThreadServiceError("Session not found.", 404);
      }

      if (!data.thread_id) {
        throw new ThreadServiceError(
          "Session is not resumable because no thread is bound yet.",
          409,
        );
      }

      return {
        sessionId: data.id,
        canvasId: data.canvas_id,
        threadId: data.thread_id,
      };
    },
  };
}

import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser } from "../../supabase/user.js";
import { createChatService } from "./chat-service.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "user@example.test",
  accessToken: "token",
  userMetadata: {},
};

describe("chat service", () => {
  it("synthesizes legacy content blocks and removes duplicate messages", async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: [
          {
            id: "m-1",
            role: "assistant",
            content: "hello",
            tool_activities: [],
            content_blocks: null,
            created_at: "2026-10-18T00:00:00Z",
          },
          {
            id: "m-2",
            role: "assistant",
            content: "hello",
            tool_activities: [],
            content_blocks: null,
            created_at: "2026-10-18T00:00:01Z",
          },
        ],
        error: null,
      }),
    };
    const service = createChatService({
      createUserClient: () => ({ from: () => query }) as never,
      threadService: { createThreadId: () => "thread-1" },
    });

    await expect(service.listMessages(user, "session-1")).resolves.toEqual([
      expect.objectContaining({
        contentBlocks: [{ type: "text", text: "hello" }],
      }),
    ]);
  });
});

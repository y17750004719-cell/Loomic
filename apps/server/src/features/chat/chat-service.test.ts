import { describe, expect, it, vi } from "vitest";

import type { AuthenticatedUser } from "../../database/user.js";
import { createChatService } from "./chat-service.js";

const user: AuthenticatedUser = {
  id: "user-1",
  email: "user@example.test",
  accessToken: "token",
  userMetadata: {},
};

function createClient(messages: unknown[], jobs: unknown[] = []) {
  const messageQuery = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockResolvedValue({ data: messages, error: null }),
  };
  const jobQuery = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
  };
  const jobsQuery = Object.assign(
    Promise.resolve({ data: jobs, error: null }),
    jobQuery,
  );
  jobsQuery.eq.mockReturnValue(jobsQuery);
  jobsQuery.select.mockReturnValue(jobsQuery);
  return {
    from: vi.fn((table: string) =>
      table === "chat_messages" ? messageQuery : jobsQuery,
    ),
  };
}

describe("chat service", () => {
  it("reconciles late video results while keeping retryable video jobs pending", async () => {
    const generationDetails = {
      version: 1,
      medium: "video",
      preferenceMode: "auto",
      modelSource: "agent_auto",
      model: "fixture-video",
      submission: "queued",
      effective: { duration: 8 },
      task: { inputImageCount: 0, hasInputVideo: false },
    };
    const client = createClient(
      [
        {
          id: "m-video",
          role: "assistant",
          content: "",
          content_blocks: ["complete", "retry", "failed"].map((id) => ({
            type: "tool",
            toolCallId: `call-${id}`,
            toolName: "generate_video",
            status: "completed",
            output: {
              jobId: id,
              jobType: "video_generation",
              jobPending: true,
              generationDetails,
            },
          })),
          created_at: "2026-11-09T00:00:00Z",
        },
      ],
      [
        {
          id: "complete",
          job_type: "video_generation",
          status: "succeeded",
          result: {
            signed_url: "https://cdn/video.mp4",
            width: 1280,
            height: 720,
            mime_type: "video/mp4",
            duration_seconds: 8,
          },
        },
        {
          id: "retry",
          job_type: "video_generation",
          status: "failed",
          attempt_count: 1,
          max_attempts: 3,
          error_message: "download interrupted",
        },
        {
          id: "failed",
          job_type: "video_generation",
          status: "dead_letter",
          error_message: "vendor rejected",
        },
      ],
    );
    const service = createChatService({
      createUserClient: () => client as never,
      threadService: { createThreadId: () => "thread-1" },
    });
    const [message] = await service.listMessages(user, "session-1");
    expect(
      message?.contentBlocks?.map((block) =>
        block.type === "tool" ? block.output?.generationDetails : null,
      ),
    ).toEqual([generationDetails, generationDetails, generationDetails]);
    expect(message?.contentBlocks).toEqual([
      expect.objectContaining({
        output: expect.objectContaining({
          success: true,
          jobPending: false,
          videoUrl: "https://cdn/video.mp4",
        }),
        artifacts: [
          expect.objectContaining({ type: "video", durationSeconds: 8 }),
        ],
      }),
      expect.objectContaining({
        output: expect.objectContaining({ jobPending: true, error: undefined }),
      }),
      expect.objectContaining({
        output: expect.objectContaining({
          success: false,
          jobPending: false,
          error: "vendor rejected",
        }),
      }),
    ]);
  });

  it("checks session access before reading statistics through the admin service", async () => {
    const getSessionStats = vi.fn();
    const single = vi
      .fn()
      .mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single,
    };
    const service = createChatService({
      createUserClient: () => ({ from: () => query }) as never,
      getSessionStats,
      threadService: { createThreadId: () => "thread" },
    });
    await expect(
      service.getSessionStats(user, "missing"),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(getSessionStats).not.toHaveBeenCalled();
    single.mockResolvedValue({ data: { id: "owned" }, error: null });
    await service.getSessionStats(user, "owned");
    expect(getSessionStats).toHaveBeenCalledWith("owned");
  });
  it("preserves consecutive messages with identical text", async () => {
    const client = createClient([
      {
        id: "m-1",
        role: "assistant",
        content: "hello",
        content_blocks: [{ type: "text", text: "hello" }],
        created_at: "2026-10-18T00:00:00Z",
      },
      {
        id: "m-2",
        role: "assistant",
        content: "hello",
        content_blocks: [{ type: "text", text: "hello" }],
        created_at: "2026-10-18T00:00:01Z",
      },
    ]);
    const service = createChatService({
      createUserClient: () => client as never,
      threadService: { createThreadId: () => "thread-1" },
    });

    await expect(service.listMessages(user, "session-1")).resolves.toEqual([
      expect.objectContaining({
        id: "m-1",
        contentBlocks: [{ type: "text", text: "hello" }],
      }),
      expect.objectContaining({
        id: "m-2",
        contentBlocks: [{ type: "text", text: "hello" }],
      }),
    ]);
  });

  it("reconciles persisted image tool blocks from terminal background jobs", async () => {
    const client = createClient(
      [
        {
          id: "m-1",
          role: "assistant",
          content: "",
          content_blocks: [
            {
              type: "tool",
              toolCallId: "call-success",
              toolName: "generate_image",
              status: "completed",
              output: { jobId: "job-success", error: "Job timed out" },
            },
            {
              type: "tool",
              toolCallId: "call-failed",
              toolName: "generate_image",
              status: "completed",
              output: { jobId: "job-failed", error: "Job timed out" },
            },
          ],
          created_at: "2026-10-18T00:00:00Z",
        },
      ],
      [
        {
          id: "job-success",
          status: "succeeded",
          result: {
            asset_id: "asset-1",
            signed_url: "https://cdn.example/image.png",
            mime_type: "image/png",
            width: 512,
            height: 512,
            canvas_node_id: "node-1",
          },
        },
        {
          id: "job-failed",
          status: "failed",
          error_code: "image_download_failed",
          error_message: "Image download failed",
        },
      ],
    );
    const service = createChatService({
      createUserClient: () => client as never,
      threadService: { createThreadId: () => "thread-1" },
    });

    const [message] = await service.listMessages(user, "session-1");
    expect(message?.contentBlocks).toEqual([
      expect.objectContaining({
        output: expect.objectContaining({
          jobStatus: "succeeded",
          jobPending: false,
          success: true,
          imageUrl: "https://cdn.example/image.png",
          assetId: "asset-1",
        }),
        outputSummary: "生成完成",
        artifacts: [
          expect.objectContaining({
            type: "image",
            jobId: "job-success",
            assetId: "asset-1",
            canvasNodeId: "node-1",
          }),
        ],
      }),
      expect.objectContaining({
        output: expect.objectContaining({
          jobStatus: "failed",
          jobPending: false,
          success: false,
          error: "Image download failed",
          errorCode: "image_download_failed",
        }),
        outputSummary: "生成失败：Image download failed",
      }),
    ]);
  });
});

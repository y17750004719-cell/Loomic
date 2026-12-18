import { afterEach, describe, expect, it, vi } from "vitest";
import { createFastifyFixture } from "../helpers/fastify-fixture.js";

import type { AgentRunService } from "../../../apps/server/src/agent/runtime.js";
import { registerRunRoutes } from "../../../apps/server/src/http/runs.js";

const fastify = createFastifyFixture();

afterEach(async () => {
  await fastify.close();
});

async function setup(options: Parameters<typeof registerRunRoutes>[2] = {}) {
  const app = fastify.open();
  const agentRuns = {
    cancelRun: vi.fn((runId: string) => ({
      runId,
      status: "canceled" as const,
    })),
    createRun: vi.fn(
      (input: { conversationId: string; sessionId: string }) => ({
        conversationId: input.conversationId,
        runId: "run-1",
        sessionId: input.sessionId,
        status: "accepted" as const,
      }),
    ),
    hasRun: vi.fn(() => true),
    streamRun: vi.fn(async function* () {}),
  } as unknown as AgentRunService;
  await registerRunRoutes(app, agentRuns, options);
  return { app, agentRuns };
}

describe("Agent run HTTP routes", () => {
  it("prefers an explicit payload model over the workspace default", async () => {
    const { app, agentRuns } = await setup({
      auth: {
        authenticate: vi.fn(async () => ({
          id: "user",
          email: "u",
          accessToken: "token",
          userMetadata: {},
        })),
      },
      settingsService: {
        getWorkspaceSettings: vi.fn(async () => ({
          defaultModel: "workspace/model:default",
          imageActions: {},
        })),
      } as never,
      viewerService: {
        ensureViewer: vi.fn(async () => ({ workspace: { id: "workspace" } })),
      } as never,
    });
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/runs",
      headers: { authorization: "Bearer token" },
      payload: {
        conversationId: "conversation-1",
        prompt: "hello",
        sessionId: "session-1",
        model: "relay/chat:selected",
      },
    });
    expect(response.statusCode).toBe(202);
    expect(agentRuns.createRun).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ model: "relay/chat:selected" }),
    );
  });

  it("validates and accepts a run request", async () => {
    const { app, agentRuns } = await setup();
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/runs",
      payload: {
        conversationId: "conversation-1",
        prompt: "Say hello",
        sessionId: "session-1",
      },
    });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toMatchObject({
      runId: "run-1",
      status: "accepted",
    });
    expect(agentRuns.createRun).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "Say hello" }),
      {},
    );
  });

  it("passes validated visible canvas bounds into run creation", async () => {
    const { app, agentRuns } = await setup();
    const bounds = { x: 400, y: 200, width: 800, height: 600 };
    const response = await app.inject({
      method: "POST",
      url: "/api/agent/runs",
      payload: {
        conversationId: "conversation-1",
        prompt: "Generate nearby",
        sessionId: "session-1",
        canvasVisibleBounds: bounds,
      },
    });
    expect(response.statusCode).toBe(202);
    expect(agentRuns.createRun).toHaveBeenCalledWith(
      expect.objectContaining({ canvasVisibleBounds: bounds }),
      {},
    );
    const invalid = await app.inject({
      method: "POST",
      url: "/api/agent/runs",
      payload: {
        conversationId: "conversation-1",
        prompt: "Generate nearby",
        sessionId: "session-1",
        canvasVisibleBounds: { ...bounds, width: 0 },
      },
    });
    expect(invalid.statusCode).toBe(400);
    expect(agentRuns.createRun).toHaveBeenCalledOnce();
  });

  it("rejects malformed and unauthorized run requests", async () => {
    const { app, agentRuns } = await setup({
      auth: { authenticate: vi.fn(async () => null) },
    });
    const malformed = await app.inject({
      method: "POST",
      url: "/api/agent/runs",
      payload: { prompt: "missing identifiers" },
    });
    const unauthorized = await app.inject({
      method: "POST",
      url: "/api/agent/runs",
      headers: { authorization: "Bearer invalid" },
      payload: {
        conversationId: "conversation-1",
        prompt: "Say hello",
        sessionId: "session-1",
      },
    });

    expect(malformed.statusCode).toBe(400);
    expect(unauthorized.statusCode).toBe(401);
    expect(agentRuns.createRun).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown run and accepts a cancellation", async () => {
    const { app, agentRuns } = await setup();
    agentRuns.cancelRun = vi
      .fn()
      .mockReturnValueOnce(null)
      .mockReturnValueOnce({ runId: "run-1", status: "canceled" });

    const missing = await app.inject({
      method: "POST",
      url: "/api/agent/runs/missing/cancel",
    });
    const canceled = await app.inject({
      method: "POST",
      url: "/api/agent/runs/run-1/cancel",
    });

    expect(missing.statusCode).toBe(404);
    expect(canceled.statusCode).toBe(202);
    expect(canceled.json()).toEqual({ runId: "run-1", status: "canceled" });
  });
});

import websocket from "@fastify/websocket";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import Fastify from "fastify";
import { expect, it } from "vitest";
import { WebSocket } from "ws";

import { createLoomicDeepAgent } from "../agent/deep-agent.js";
import { createSupabaseCheckpointer } from "../agent/persistence/supabase-checkpointer.js";
import { createSupabaseStore } from "../agent/persistence/supabase-store.js";
import { createAgentRunService } from "../agent/runtime.js";
import { loadServerEnv } from "../config/env.js";
import { createAgentRunMetadataService } from "../features/agent-runs/agent-run-service.js";
import { createViewerService } from "../features/bootstrap/ensure-user-foundation.js";
import { createChatService } from "../features/chat/chat-service.js";
import { createThreadService } from "../features/chat/thread-service.js";
import { createProjectService } from "../features/projects/project-service.js";
import { createAdminSupabaseClient } from "../supabase/admin.js";
import {
  createLocalRequestAuthenticator,
  createUserSupabaseClientFactory,
} from "../supabase/user.js";
import { ConnectionManager } from "./connection-manager.js";
import { registerWsRoute } from "./handler.js";

it.skipIf(process.env.LOOMIC_TEST_LOCAL_AGENT !== "1")(
  "streams a local DeepAgent response and reloads PostgreSQL messages and checkpoints",
  async () => {
    const env = loadServerEnv({
      authMode: "local",
      agentBackendMode: "state",
      providerConnections: [],
    });
    expect(["127.0.0.1", "localhost"]).toContain(
      new URL(env.supabaseUrl as string).hostname,
    );
    expect(["127.0.0.1", "localhost"]).toContain(
      new URL(env.supabaseDbUrl as string).hostname,
    );
    const admin = createAdminSupabaseClient(env);
    const auth = createLocalRequestAuthenticator();
    const user = await auth.authenticate({ headers: {} });
    if (!user) throw new Error("Local user unavailable");
    const viewerService = createViewerService({ getAdminClient: () => admin });
    const viewer = await viewerService.ensureViewer(user);
    expect(user.id).toBe(viewer.profile.id);
    const createUserClient = createUserSupabaseClientFactory(env);
    const projectService = createProjectService({
      createUserClient,
      getAdminClient: () => admin,
      viewerService,
      localStorageRoot: env.localStorageRoot,
    });
    const project = await projectService.createProject(user, {
      name: "Local Agent integration test",
    });
    const canvasId = project.primaryCanvas?.id;
    if (!canvasId) throw new Error("Test canvas unavailable");
    const threadService = createThreadService({ createUserClient });
    const chatService = createChatService({ createUserClient, threadService });
    const session = await chatService.createSession(
      user,
      canvasId,
      "Local Agent integration test",
    );
    const { threadId } = await threadService.resolveOwnedSessionThread(
      user,
      session.id,
    );
    const checkpointer = await createSupabaseCheckpointer({
      connectionString: env.supabaseDbUrl as string,
    });
    const store = await createSupabaseStore({
      connectionString: env.supabaseDbUrl as string,
    });
    const server = Fastify();
    let socket: WebSocket | undefined;
    try {
      const reply = "Local persisted reply";
      const agentRunMetadataService = createAgentRunMetadataService({
        getAdminClient: () => admin,
      });
      const connectionManager = new ConnectionManager();
      const agentRuns = createAgentRunService({
        env,
        agentPersistenceService: {
          getPersistence: async () => ({ checkpointer, store }),
        },
        agentFactory: (options) =>
          createLoomicDeepAgent({
            ...options,
            model: new FakeListChatModel({ responses: [reply] }),
          }),
        agentRunMetadataService,
      });
      await server.register(websocket);
      await registerWsRoute(server, {
        agentRuns,
        agentRunMetadataService,
        auth,
        chatService,
        connectionManager,
        threadService,
      });
      await server.listen({ host: "127.0.0.1", port: 0 });
      const address = server.server.address();
      if (!address || typeof address === "string")
        throw new Error("Test port unavailable");
      await chatService.createMessage(user, session.id, {
        role: "user",
        content: "Say hello",
      });
      socket = new WebSocket(
        `ws://127.0.0.1:${address.port}/api/ws?connectionId=local-integration`,
      );
      const streamSocket = socket;
      const events = await new Promise<Array<Record<string, unknown>>>(
        (resolve, reject) => {
          const events: Array<Record<string, unknown>> = [];
          const timer = setTimeout(
            () => reject(new Error("Local Agent stream timed out")),
            15_000,
          );
          streamSocket.on("error", (error) => {
            clearTimeout(timer);
            reject(error);
          });
          streamSocket.on("open", () =>
            streamSocket.send(
              JSON.stringify({
                type: "command",
                action: "agent.run",
                payload: {
                  conversationId: canvasId,
                  canvasId,
                  sessionId: session.id,
                  prompt: "Say hello",
                },
              }),
            ),
          );
          streamSocket.on("message", (raw) => {
            const message = JSON.parse(raw.toString());
            if (message.type === "event") events.push(message.event);
            if (["run.completed", "run.failed"].includes(message.event?.type)) {
              clearTimeout(timer);
              resolve(events);
            }
          });
        },
      );
      expect(events.at(-1)).toMatchObject({ type: "run.completed" });
      expect(
        events
          .filter((event) => event.type === "message.delta")
          .map((event) => event.delta)
          .join(""),
      ).toBe(reply);
      await expect
        .poll(async () =>
          (await chatService.listMessages(user, session.id)).map(
            (message) => message.content,
          ),
        )
        .toEqual(["Say hello", reply]);
      const checkpoint = await checkpointer.getTuple({
        configurable: { thread_id: threadId },
      });
      expect(checkpoint?.checkpoint.channel_values.messages).toEqual(
        expect.arrayContaining([expect.objectContaining({ content: reply })]),
      );
    } finally {
      socket?.close();
      await server.close();
      await checkpointer.deleteThread(threadId);
      await checkpointer.end();
      await store.stop();
      const { error } = await admin
        .from("projects")
        .delete()
        .eq("id", project.id);
      expect(error, "test project cleanup").toBeNull();
    }
  },
  30_000,
);

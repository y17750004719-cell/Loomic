import type { BaseLanguageModel } from "@langchain/core/language_models/base";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatVertexAI } from "@langchain/google-vertexai";
import type {
  BaseCheckpointSaver,
  BaseStore,
} from "@langchain/langgraph-checkpoint";
import { ChatOpenAICompletions, ChatOpenAIResponses } from "@langchain/openai";
import {
  classifyConnectionModel,
  getGeminiThinkingConfig,
} from "@loomic/shared";
import {
  createFilesystemMiddleware,
  createPatchToolCallsMiddleware,
  createSubAgentMiddleware,
} from "deepagents";
import {
  type AgentMiddleware,
  createAgent,
  todoListMiddleware,
} from "langchain";
import { classifyProviderModel } from "../addons/registry.js";
import { resolveModelContext } from "../config/model-profiles.js";
import { contextBudget } from "./context-budget.js";

import { getProviderAddon } from "../addons/registry.js";
import {
  DEFAULT_AGENT_MODEL,
  DEFAULT_GOOGLE_AGENT_MODEL,
  type ServerEnv,
} from "../config/env.js";
import type { LocalClient } from "../database/user.js";
import { createDeepSeekChatModel } from "../providers/deepseek/deepseek-adapter.js";
import { isDeepSeekConnection } from "../providers/deepseek/deepseek-config.js";
import { structuredLogger } from "../utils/structured-logger.js";
import {
  type AgentBackendResult,
  createAgentBackend,
  createReadOnlyBackendFactory,
} from "./backends/index.js";
import { createContextMiddleware } from "./compaction.js";
import { createImageVision } from "./image-vision.js";
import { LOOMIC_SYSTEM_PROMPT } from "./prompts/loomic-main.js";
import { readonlyToolsMiddleware } from "./readonly-tools.js";
import { createResponsesFetch } from "./responses-fetch.js";
import { createVideoSubAgent } from "./sub-agents.js";
import type {
  PersistImageFn,
  SubmitImageJobFn,
} from "./tools/image-generate.js";
import { createMainAgentTools } from "./tools/index.js";
import type { SubmitVideoJobFn } from "./tools/video-generate.js";
import type { WorkspaceSkillEntry } from "./workspace-skills.js";

export type LoomicAgent = Pick<
  ReturnType<typeof createAgent>,
  "stream" | "streamEvents"
> & { dispose?: () => void };

export type LoomicAgentFactory = (options: {
  backendResult?: AgentBackendResult;
  canvasId?: string;
  checkpointer?: BaseCheckpointSaver;
  createUserClient?: (accessToken: string) => LocalClient;
  env: ServerEnv;
  model?: BaseLanguageModel | string;
  persistImage?: PersistImageFn;

  submitImageJob?: SubmitImageJobFn;
  submitVideoJob?: SubmitVideoJobFn;
  store?: BaseStore;
  workspaceSkills?: WorkspaceSkillEntry[];
}) => LoomicAgent;

export function createLoomicDeepAgent(options: {
  backendResult?: AgentBackendResult;
  canvasId?: string;
  checkpointer?: BaseCheckpointSaver;
  createUserClient?: (accessToken: string) => LocalClient;
  env: ServerEnv;
  model?: BaseLanguageModel | string;
  persistImage?: PersistImageFn;

  submitImageJob?: SubmitImageJobFn;
  submitVideoJob?: SubmitVideoJobFn;
  store?: BaseStore;
  workspaceSkills?: WorkspaceSkillEntry[];
}): LoomicAgent {
  const backendResult =
    options.backendResult ?? createAgentBackend(options.env, options.canvasId);
  const backend = createReadOnlyBackendFactory(backendResult.factory);

  const modelSpec = options.model ?? createDefaultModelSpecifier(options.env);
  const resolvedModel =
    typeof modelSpec === "string"
      ? createStreamingChatModel(modelSpec, options.env)
      : modelSpec;

  const createUserClient =
    options.createUserClient ??
    ((_accessToken: string): never => {
      throw new Error("A user client is unavailable for this agent run.");
    });

  let systemPrompt = LOOMIC_SYSTEM_PROMPT;

  // Inject enabled skills (both system and user-created) into the system prompt.
  // All skills are loaded from the database via loadWorkspaceSkills() in runtime.ts.
  const wsSkills = options.workspaceSkills ?? [];
  if (wsSkills.length > 0) {
    const skillsList = wsSkills
      .map((s) => {
        let line = `- **${s.name}**: ${s.description}\n  → Read \`${s.path}\` for full instructions`;
        if (s.files.length > 0) {
          const counts: Record<string, number> = {};
          for (const f of s.files) {
            const dir = f.path.split("/")[0] ?? "other";
            counts[dir] = (counts[dir] ?? 0) + 1;
          }
          const summary = Object.entries(counts)
            .map(([dir, n]) => `${dir}/ (${n})`)
            .join(", ");
          line += `\n  → Has: ${summary}`;
        }
        return line;
      })
      .join("\n");
    systemPrompt += `\n\n## Skills\n\nThe following skills are enabled in this workspace:\n${skillsList}`;
  }

  const imageVision = createImageVision({
    createUserClient,
    ...(options.env.authMode === "local"
      ? { localStorageRoot: options.env.localStorageRoot }
      : {}),
  });
  const tools = createMainAgentTools(backend, {
    imageVision,
    createUserClient,
    ...(options.env.authMode === "local"
      ? {
          localStorageRoot: options.env.localStorageRoot,
        }
      : {}),
    ...(options.persistImage ? { persistImage: options.persistImage } : {}),
    ...(options.submitImageJob
      ? { submitImageJob: options.submitImageJob }
      : {}),
    ...(options.submitVideoJob
      ? { submitVideoJob: options.submitVideoJob }
      : {}),
    providerConnections: options.env.providerConnections,
  });
  const route = typeof modelSpec === "string" ? modelSpec : "injected-model";
  const resolved = resolveModelContext(
    route,
    options.env,
    resolvedModel.profile,
  );
  const makeMiddleware = (emitContext = false) => ({
    preSubAgent: [
      todoListMiddleware(),
      createFilesystemMiddleware({ backend }),
    ] as const,
    postSubAgent: [
      createPatchToolCallsMiddleware(),
      readonlyToolsMiddleware,
      imageVision.middleware,
      createContextMiddleware({
        model: resolvedModel,
        resolved,
        emitContext,
      }),
    ] as const,
  });
  // Assemble the public DeepAgents middleware explicitly so there is one budget/summary owner.
  const middleware = makeMiddleware(true);
  const subAgentMiddleware = makeMiddleware();
  const agent = createAgent({
    model: resolvedModel,
    systemPrompt,
    tools,
    middleware: [
      ...middleware.preSubAgent,
      createSubAgentMiddleware({
        defaultModel: resolvedModel,
        defaultTools: tools,
        // shortcut: DeepAgents bundles older LangChain types; remove casts when versions align.
        defaultMiddleware: [
          ...subAgentMiddleware.preSubAgent,
          ...subAgentMiddleware.postSubAgent,
        ] as unknown as NonNullable<
          Parameters<typeof createSubAgentMiddleware>[0]["defaultMiddleware"]
        >,
        generalPurposeAgent: false,
        subagents: [
          { ...createVideoSubAgent(options.submitVideoJob), middleware: [] },
          {
            name: "general-purpose",
            description:
              "Analyze project files and canvas content, or generate new media under the same read-only restrictions as the main assistant.",
            systemPrompt: LOOMIC_SYSTEM_PROMPT,
            tools,
          },
        ],
      }),
      ...middleware.postSubAgent,
    ] as unknown as AgentMiddleware[],
    ...(options.checkpointer ? { checkpointer: options.checkpointer } : {}),
    ...(options.store ? { store: options.store } : {}),
    name: "loomic",
  }).withConfig({
    recursionLimit: 1000,
    metadata: { ls_integration: "deepagents" },
  });

  return Object.assign(agent, { dispose: imageVision.dispose });
}

/**
 * Create a streaming chat model from a `<provider>:<model-id>` specifier.
 *
 * Supported providers are connection-scoped Responses/Gemini routes and the
 * official Google Developer or Vertex AI route.
 */
export function createStreamingChatModel(
  specifier: string,
  env: ServerEnv,
): BaseLanguageModel {
  const { outputReserve } = contextBudget(resolveModelContext(specifier, env));
  const colonIdx = specifier.indexOf(":");
  let provider =
    colonIdx > 0 ? specifier.slice(0, colonIdx) : "change2pro/responses";
  const modelName = colonIdx > 0 ? specifier.slice(colonIdx + 1) : specifier;

  let connection = undefined;
  if (provider.includes("/")) {
    const [providerId, route] = provider.split("/", 2);
    connection = env.providerConnections.find(
      (candidate) =>
        candidate.providerId === providerId &&
        candidate.enabled &&
        classifyProviderModel(candidate, modelName) === "chat" &&
        candidate.models.includes(modelName) &&
        (candidate.connectionId === route || candidate.protocol === route),
    );
    provider = connection?.protocol ?? route ?? provider;
  }

  const addon = connection ? getProviderAddon(connection) : undefined;
  if (
    connection &&
    addon &&
    "createChatModel" in addon &&
    connection.protocol === "chat-completions"
  ) {
    if (!connection.apiKey)
      throw new Error(
        `${addon.manifest.displayName} API key is not configured.`,
      );
    return addon.createChatModel({
      apiKey: connection.apiKey,
      modelName,
      maxTokens: outputReserve,
    });
  }

  if (connection && isDeepSeekConnection(connection)) {
    if (!connection.apiKey) {
      throw new Error("DeepSeek official API key is not configured.");
    }
    if (connection.protocol === "chat-completions") {
      return createDeepSeekChatModel({
        apiKey: connection.apiKey,
        modelName,
        maxTokens: outputReserve,
      });
    }
  }

  const hasGoogleApiKey = !!env.googleApiKey;
  const hasVertexAI = !!(env.googleVertexProject && env.googleVertexLocation);
  const hasGoogle = hasGoogleApiKey || hasVertexAI;

  if (provider === "google" && !hasGoogle) {
    throw new Error(
      "Google route is not configured. Set GOOGLE_API_KEY or Vertex AI credentials.",
    );
  }

  const geminiThinking = getGeminiThinkingConfig(
    connection?.modelRules?.[modelName]?.baseModel ?? modelName,
    connection?.modelRules?.[modelName]?.supportsThinking,
  );

  switch (provider) {
    case "google":
      // Prefer Vertex AI (service account) when configured; fall back to Developer API key
      if (hasVertexAI) {
        const vertexProject = env.googleVertexProject;
        const vertexLocation = env.googleVertexLocation;
        if (!vertexProject || !vertexLocation) {
          throw new Error("Vertex AI credentials are incomplete.");
        }
        structuredLogger.info("agent_model_vertex_selected", {
          model: modelName,
          project: vertexProject,
          location: vertexLocation,
        });
        return new ChatVertexAI({
          model: modelName,
          location: vertexLocation,
          authOptions: { projectId: vertexProject },
          streaming: true,
          maxOutputTokens: outputReserve,
        });
      }
      if (!env.googleApiKey) {
        throw new Error("Google API key is not configured.");
      }
      return new ChatGoogleGenerativeAI({
        model: modelName,
        apiKey: env.googleApiKey,
        streaming: true,
        maxOutputTokens: outputReserve,
        ...(geminiThinking ? { thinkingConfig: geminiThinking } : {}),
      });
    case "openai-image":
    case "responses":
      if (!connection?.apiKey) {
        throw new Error(
          `Provider connection is not configured: ${connection?.connectionId ?? "change2pro/chat-responses"}`,
        );
      }
      return new ChatOpenAIResponses({
        maxTokens: outputReserve,
        model: modelName,
        streaming: true,
        maxRetries: 0,
        apiKey: connection.apiKey,
        configuration: {
          baseURL: connection.baseUrl,
          maxRetries: 0,
          fetch: createResponsesFetch({
            connectionId: connection.connectionId,
            model: modelName,
          }),
        },
      });
    case "chat-completions":
      if (!connection?.apiKey) {
        throw new Error(
          `Provider connection is not configured: ${connection?.connectionId ?? provider}`,
        );
      }
      return new ChatOpenAICompletions({
        maxTokens: outputReserve,
        model: modelName,
        streaming: true,
        apiKey: connection.apiKey,
        configuration: { baseURL: connection.baseUrl },
      });
    case "gemini":
      if (!connection?.apiKey) {
        throw new Error(
          `Provider connection is not configured: ${connection?.connectionId ?? "change2pro/chat-gemini"}`,
        );
      }
      return new ChatGoogleGenerativeAI({
        model: modelName,
        apiKey: connection.apiKey,
        baseUrl: connection.baseUrl,
        maxOutputTokens: outputReserve,
        apiVersion: "v1beta",
        streaming: true,
        ...(geminiThinking ? { thinkingConfig: geminiThinking } : {}),
      });
    default:
      throw new Error(`Unsupported model route: ${provider}`);
  }
}

/** Known model-name prefixes that map to Google Gemini. */
const GOOGLE_MODEL_PREFIXES = ["gemini-"];

export function createDefaultModelSpecifier(
  env: Pick<ServerEnv, "agentModel">,
) {
  const model = env.agentModel;
  // Already has an explicit provider prefix — pass through as-is.
  if (model.includes(":")) return model;
  // Auto-detect Google models by name prefix.
  if (GOOGLE_MODEL_PREFIXES.some((p) => model.startsWith(p)))
    return `google:${model}`;
  const defaultRoute = DEFAULT_AGENT_MODEL.slice(
    0,
    DEFAULT_AGENT_MODEL.lastIndexOf(":"),
  );
  return `${defaultRoute}:${model}`;
}

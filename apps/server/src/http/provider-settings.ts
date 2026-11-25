import {
  type ModelRules,
  classifyConnectionModel,
  classifyModel,
} from "@loomic/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import {
  classifyProviderModel,
  getProviderAddon,
  isKnownProviderProtocol,
  providerAddons,
} from "../addons/registry.js";
import type { ProviderConnection } from "../config/env.js";
import {
  type RuntimeProviderConfigStore,
  isHttpUrl,
  modelContextSettingSchema,
  modelRulesSettingSchema,
} from "../config/runtime-provider-config.js";
import type { RequestAuthenticator } from "../database/user.js";
import {
  getBuiltinProviders,
  isBuiltinConnection,
} from "../providers/builtin-registry.js";
import { fetchDeepSeekModels } from "../providers/deepseek/deepseek-adapter.js";
import {
  DEEPSEEK_CONFIG,
  isDeepSeekConnection,
} from "../providers/deepseek/deepseek-config.js";

const connectionSettingsSchema = z
  .object({
    displayName: z.string().trim().max(120).optional(),
    modelContexts: z.record(z.string(), modelContextSettingSchema).optional(),
    connectionId: z
      .string()
      .min(1)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    baseUrl: z.string().url().refine(isHttpUrl),
    providerId: z
      .string()
      .min(1)
      .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i)
      .optional(),
    newProvider: z.boolean().optional(),
    protocol: z.string().min(1).max(64).optional(),
    capabilities: z
      .array(z.enum(["chat", "image", "video", "workflow"]))
      .optional(),
    models: z.array(z.string().trim().min(1)).optional(),
    modelRules: modelRulesSettingSchema.optional(),
    enabled: z.boolean().optional(),
    webToolsEnabled: z.boolean().optional(),
    apiKey: z.string().trim().min(1).max(4096).optional(),
    clearApiKey: z.boolean().optional(),
  })
  .strict();

const createSchema = connectionSettingsSchema
  .omit({ clearApiKey: true })
  .partial({ connectionId: true })
  .required({ protocol: true, providerId: true });

const updateSchema = z.object({
  providers: z.array(
    connectionSettingsSchema.refine(
      (provider) => !(provider.clearApiKey && provider.apiKey !== undefined),
    ),
  ),
});

const importModelsSchema = z
  .object({
    models: z.array(z.string().trim().min(1)).min(1),
    modelRules: modelRulesSettingSchema.optional(),
    modelContexts: z.record(z.string(), modelContextSettingSchema).optional(),
  })
  .strict();

const fetchModelsQuerySchema = z
  .object({ connectionId: z.string().trim().min(1).optional() })
  .strict();

const temporaryConnectionSchema = z
  .object({
    providerId: z
      .string()
      .min(1)
      .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i)
      .optional(),
    protocol: z.enum([
      "responses",
      "chat-completions",
      "openai-image",
      "openai-video",
      "gemini",
    ]),
    baseUrl: z.string().url().refine(isHttpUrl),
    apiKey: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .regex(/^[^\r\n]+$/),
  })
  .strict();

type ModelDiscoveryResult = {
  models: string[];
  error?: string;
  metadata?: DiscoveredModelMetadata[];
};

async function fetchModelsFromProvider(
  connection: Pick<ProviderConnection, "protocol" | "baseUrl" | "apiKey"> & {
    providerId?: string | undefined;
    connectionId?: string;
  },
): Promise<ModelDiscoveryResult> {
  if (
    connection.providerId === DEEPSEEK_CONFIG.providerId &&
    (connection.connectionId === DEEPSEEK_CONFIG.connectionId ||
      connection.baseUrl.replace(/\/+$/, "") === DEEPSEEK_CONFIG.baseUrl)
  ) {
    return connection.apiKey
      ? fetchDeepSeekModels(connection.apiKey)
      : { models: [], error: "API key is required." };
  }
  const baseUrl = connection.baseUrl.replace(/\/+$/, "");
  const isGemini = connection.protocol === "gemini";
  const url = isGemini
    ? `${baseUrl.replace(/\/v1(?:beta)?$/, "")}/v1beta/models`
    : `${baseUrl}${/\/v\d+(?:beta\d*)?$/.test(baseUrl) ? "" : "/v1"}/models`;
  const signal = AbortSignal.timeout(10_000);
  const models: string[] = [];
  const metadata: DiscoveredModelMetadata[] = [];
  const tokens = new Set<string>();
  let pageUrl = url;
  try {
    for (let page = 0; page < 100; page++) {
      const response = await fetch(pageUrl, {
        headers: {
          Authorization: `Bearer ${connection.apiKey}`,
          ...(isGemini ? { "x-goog-api-key": connection.apiKey ?? "" } : {}),
        },
        signal,
        redirect: "error",
      });
      if (!response.ok) return { models: [], error: `HTTP ${response.status}` };
      const body = z
        .object({
          data: z.array(z.unknown()).optional(),
          models: z.array(z.unknown()).optional(),
          nextPageToken: z.string().optional(),
        })
        .parse(await response.json());
      const entries = body.data ?? body.models;
      if (!entries)
        return { models: [], error: "Invalid model list response." };
      for (const entry of entries) {
        const parsed = z
          .object({ id: z.string().optional(), name: z.string().optional() })
          .passthrough()
          .safeParse(typeof entry === "string" ? { id: entry } : entry);
        if (!parsed.success) continue;
        const rawId = parsed.data.id ?? parsed.data.name;
        if (!rawId) continue;
        const id = isGemini
          ? rawId.trim().replace(/^models\//, "")
          : rawId.trim();
        if (!id) continue;
        models.push(id);
        if (isGemini) {
          const details = z
            .object({
              displayName: z.string().optional().catch(undefined),
              inputTokenLimit: z
                .number()
                .int()
                .positive()
                .optional()
                .catch(undefined),
              outputTokenLimit: z
                .number()
                .int()
                .positive()
                .optional()
                .catch(undefined),
              supportedGenerationMethods: z
                .array(z.string())
                .optional()
                .catch(undefined),
              thinking: z.boolean().optional().catch(undefined),
            })
            .parse(parsed.data);
          const present = Object.fromEntries(
            Object.entries(details).filter(([, value]) => value !== undefined),
          );
          if (Object.keys(present).length)
            metadata.push({
              id,
              connectionId: connection.connectionId ?? "temp-preview",
              ...present,
            });
        }
      }
      const token = isGemini ? body.nextPageToken : undefined;
      if (!token) return { models, ...(metadata.length ? { metadata } : {}) };
      if (tokens.has(token))
        return {
          models: [],
          error: "Provider repeated a model pagination token.",
        };
      tokens.add(token);
      pageUrl = `${url}?pageToken=${encodeURIComponent(token)}`;
    }
    return { models: [], error: "Provider model catalog exceeded 100 pages." };
  } catch {
    return {
      models: [],
      error: signal.aborted
        ? "Model discovery timed out after 10 seconds."
        : "Failed to fetch models.",
    };
  }
}

type DiscoveredModelMetadata = {
  id: string;
  connectionId: string;
  displayName?: string | undefined;
  inputTokenLimit?: number | undefined;
  outputTokenLimit?: number | undefined;
  supportedGenerationMethods?: string[] | undefined;
  thinking?: boolean | undefined;
};

function modelDiscoveryResponse(
  rawModels: string[],
  failures: Array<{ connectionId: string; message: string }>,
  metadata: DiscoveredModelMetadata[] = [],
  rules?: ModelRules,
  classify?: (model: string) => "chat" | "image" | "video",
) {
  const raw = [...new Set(rawModels)];
  const models = {
    chat: [] as string[],
    image: [] as string[],
    video: [] as string[],
  };
  for (const model of raw)
    models[
      classify ? classify(model) : classifyConnectionModel(model, rules)
    ].push(model);
  for (const category of Object.values(models)) category.sort();
  return {
    total: raw.length,
    models,
    raw,
    failures,
    ...(metadata.length ? { metadata } : {}),
  };
}

export async function registerProviderSettingsRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    store: RuntimeProviderConfigStore;
    onChange: (connections: ProviderConnection[]) => void;
  },
) {
  function providerSettingsResponse(
    connections = options.store.getConnections(),
  ) {
    return {
      providers: connections
        .filter((connection) => options.store.isConnectionEnabled(connection))
        .map(publicProvider),
      builtinProviderIds: getBuiltinProviders()
        .filter((provider) => {
          const addon = providerAddons.find(
            (item) => item.builtin.providerId === provider.providerId,
          );
          return !addon || options.store.isAddonEnabled(addon.manifest.id);
        })
        .map((provider) => provider.providerId),
    };
  }

  app.get("/api/provider-settings", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return sendUnauthorized(reply);
    return reply.send(providerSettingsResponse());
  });

  app.get("/api/provider-settings/models", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return sendUnauthorized(reply);
    const parsedQuery = fetchModelsQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply
        .code(400)
        .send({ message: "Invalid model discovery query." });
    }
    const { connectionId } = parsedQuery.data;
    const connections = options.store
      .getConnections()
      .filter(
        (connection) =>
          options.store.isConnectionEnabled(connection) &&
          (connection.enabled || isBuiltinConnection(connection)) &&
          connection.apiKey &&
          (connectionId === undefined ||
            connection.connectionId === connectionId),
      );
    if (connections.length === 0) {
      if (connectionId !== undefined) {
        return reply.code(404).send({
          message: "Connection not found, disabled, or missing an API key.",
        });
      }
      return reply.code(400).send({
        message:
          "No active provider connections found. Save an enabled connection with an API key first.",
      });
    }
    const results = await Promise.allSettled(
      connections.map(fetchModelsFromProvider),
    );
    const owners = new Map<string, ProviderConnection>();
    const rawModels: string[] = [];
    const metadata: DiscoveredModelMetadata[] = [];
    const failures: Array<{ connectionId: string; message: string }> = [];
    for (const [index, connection] of connections.entries()) {
      const result = results[index];
      const error =
        result?.status === "fulfilled"
          ? result.value.error
          : "Failed to fetch models.";
      if (error) {
        failures.push({
          connectionId: connection.connectionId,
          message: error,
        });
      } else if (result?.status === "fulfilled") {
        rawModels.push(...result.value.models);
        for (const model of result.value.models) owners.set(model, connection);
        if ("metadata" in result.value)
          metadata.push(...(result.value.metadata ?? []));
      }
    }
    if (rawModels.length === 0) {
      return reply
        .code(failures.length === connections.length ? 502 : 404)
        .send({
          message:
            failures.length === connections.length
              ? `Failed to fetch models from providers. ${failures.map((failure) => `${failure.connectionId}: ${failure.message}`).join(" ")}`
              : connectionId
                ? "No models found for this connection."
                : "No models found from configured providers.",
          failures,
        });
    }
    return reply.send(
      modelDiscoveryResponse(
        rawModels,
        failures,
        metadata,
        Object.assign({}, ...connections.map((item) => item.modelRules)),
        (model) => {
          const owner = owners.get(model);
          return owner
            ? (classifyProviderModel(owner, model) ??
                classifyConnectionModel(model, owner.modelRules))
            : classifyModel(model);
        },
      ),
    );
  });

  app.post<{ Body: unknown }>(
    "/api/provider-settings/models/preview",
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthorized(reply);
      const parsed = temporaryConnectionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ message: "Invalid connection parameters." });
      }
      const addon = providerAddons.find(
        (item) => item.builtin.providerId === parsed.data.providerId,
      );
      if (addon && !options.store.isAddonEnabled(addon.manifest.id))
        return reply
          .code(409)
          .send({ message: "Enable this plugin before fetching models." });
      const result = await fetchModelsFromProvider(parsed.data);
      if (result.error) {
        return reply.code(502).send({
          message: result.error,
          ...modelDiscoveryResponse(
            [],
            [
              {
                connectionId: "temp-preview",
                message: result.error,
              },
            ],
          ),
        });
      }
      return reply.send(
        modelDiscoveryResponse(
          result.models,
          [],
          "metadata" in result ? result.metadata : [],
          undefined,
          addon && "classifyModel" in addon ? addon.classifyModel : undefined,
        ),
      );
    },
  );

  app.patch<{ Params: { connectionId: string }; Body: unknown }>(
    "/api/provider-settings/connections/:connectionId",
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthorized(reply);
      const parsed = importModelsSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ message: "Models must be a non-empty array of model IDs." });
      }
      const connection = options.store
        .getConnections()
        .find((item) => item.connectionId === request.params.connectionId);
      if (!connection || !options.store.isConnectionEnabled(connection)) {
        return reply
          .code(404)
          .send({ message: "Provider connection not found." });
      }
      if (
        isBuiltinConnection(connection) &&
        Object.keys(parsed.data.modelRules ?? {}).length
      )
        return reply.code(400).send({
          message:
            "Built-in model rules are owned by their dedicated provider.",
        });
      if (
        getProviderAddon(connection) &&
        parsed.data.models.some(
          (model) =>
            classifyProviderModel(connection, model) !==
            connection.capabilities[0],
        )
      ) {
        return reply.code(400).send({
          message: "Model category does not match this add-on connection.",
        });
      }
      try {
        const connections = await options.store.update([
          {
            connectionId: connection.connectionId,
            baseUrl: connection.baseUrl,
            models: [...new Set(parsed.data.models)],
            ...(parsed.data.modelRules
              ? { modelRules: parsed.data.modelRules }
              : {}),
            ...(parsed.data.modelContexts
              ? { modelContexts: parsed.data.modelContexts }
              : {}),
          },
        ]);
        options.onChange(connections);
        return reply.send(providerSettingsResponse(connections));
      } catch (error) {
        app.log.error({ err: error }, "Failed to import provider models");
        return reply.code(500).send({ message: "Failed to save models." });
      }
    },
  );

  app.post<{ Body: unknown }>(
    "/api/provider-settings/connections",
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthorized(reply);
      const parsed = createSchema.safeParse(request.body);
      if (!parsed.success || !isKnownProviderProtocol(parsed.data.protocol))
        return reply.code(400).send({ message: "Invalid provider settings." });
      try {
        const { connection, created } = await options.store.createConnection(
          parsed.data,
        );
        if (created) options.onChange(options.store.getConnections());
        return reply.code(created ? 201 : 200).send({
          ...providerSettingsResponse(),
          connection: publicProvider(connection),
        });
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.startsWith("Invalid provider settings")
        )
          return reply.code(400).send({ message: error.message });
        if (
          error instanceof Error &&
          error.message.startsWith("Unknown provider ID")
        )
          return reply.code(400).send({ message: error.message });
        if (
          error instanceof Error &&
          (error.message.startsWith("Connection ID is already in use") ||
            error.message.startsWith("Provider ID is already in use"))
        )
          return reply.code(409).send({ message: error.message });
        if (
          error instanceof Error &&
          error.message.startsWith("Could not allocate")
        )
          return reply.code(503).send({ message: error.message });
        app.log.error({ err: error }, "Failed to create provider connection");
        return reply
          .code(500)
          .send({ message: "Failed to create provider connection." });
      }
    },
  );

  app.put<{ Body: unknown }>(
    "/api/provider-settings",
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthorized(reply);

      const parsed = updateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ message: "Invalid provider settings." });
      }
      if (
        parsed.data.providers.some((provider) => !isValidBuiltinPatch(provider))
      ) {
        return reply.code(400).send({
          message:
            "Built-in provider settings cannot change provider, endpoint, or supported capabilities.",
        });
      }

      try {
        const patches = parsed.data.providers;
        if (
          patches.some((patch) =>
            providerAddons.some(
              (addon) =>
                addon.connections.some(
                  (connection) =>
                    connection.connectionId === patch.connectionId,
                ) && !options.store.isAddonEnabled(addon.manifest.id),
            ),
          )
        )
          return reply
            .code(404)
            .send({ message: "Provider connection not found." });
        const connections = await options.store.update(patches);
        options.onChange(connections);
        return reply.send(providerSettingsResponse(connections));
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.startsWith("Invalid provider settings")
        ) {
          return reply.code(400).send({ message: error.message });
        }
        if (
          error instanceof Error &&
          error.message.startsWith("Unknown provider")
        ) {
          return reply.code(404).send({ message: error.message });
        }
        app.log.error({ err: error }, "Failed to save provider settings");
        return reply
          .code(500)
          .send({ message: "Failed to save provider settings." });
      }
    },
  );

  app.delete<{ Params: { connectionId: string } }>(
    "/api/provider-settings/:connectionId",
    async (request, reply) => {
      const user = await options.auth.authenticate(request);
      if (!user) return sendUnauthorized(reply);
      const connection = options.store
        .getConnections()
        .find((item) => item.connectionId === request.params.connectionId);
      if (connection && !options.store.isConnectionEnabled(connection))
        return reply
          .code(404)
          .send({ message: "Provider connection not found." });
      if (connection && isBuiltinConnection(connection)) {
        return reply.code(400).send({
          message: `${connection.providerId} is built in and cannot be deleted. Clear its API key to deactivate it.`,
        });
      }
      try {
        const connections = await options.store.deleteConnection(
          request.params.connectionId,
        );
        options.onChange(connections);
        return reply.send(providerSettingsResponse(connections));
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Provider connection not found."
        ) {
          return reply.code(404).send({ message: error.message });
        }
        app.log.error({ err: error }, "Failed to delete provider connection");
        return reply
          .code(500)
          .send({ message: "Failed to delete provider connection." });
      }
    },
  );
}

function publicProvider(provider: ProviderConnection) {
  const { apiKey, ...settings } = provider;
  return {
    ...settings,
    hasKey: Boolean(apiKey),
    keyPreview: maskSecret(apiKey),
    isBuiltin: isBuiltinConnection(provider),
  };
}

function isValidBuiltinPatch(
  patch: z.infer<typeof updateSchema>["providers"][number],
) {
  if (
    (providerAddons.find((addon) =>
      addon.connections.some(
        (connection) => connection.connectionId === patch.connectionId,
      ),
    ) ||
      patch.connectionId === DEEPSEEK_CONFIG.connectionId) &&
    Object.keys(patch.modelRules ?? {}).length
  )
    return false;
  const addon = providerAddons.find((addon) =>
    addon.connections.some(
      (connection) => connection.connectionId === patch.connectionId,
    ),
  );
  if (addon) return addon.isValidSettingsPatch(patch);
  if (patch.protocol && !isKnownProviderProtocol(patch.protocol)) return false;
  if (patch.connectionId !== DEEPSEEK_CONFIG.connectionId) return true;
  return (
    patch.providerId === DEEPSEEK_CONFIG.providerId &&
    (patch.protocol === "responses" || patch.protocol === "chat-completions") &&
    patch.baseUrl === DEEPSEEK_CONFIG.baseUrl &&
    patch.capabilities?.length === DEEPSEEK_CONFIG.capabilities.length &&
    patch.capabilities[0] === DEEPSEEK_CONFIG.capabilities[0]
  );
}

function maskSecret(secret: string | undefined) {
  if (!secret) return "";

  // Short keys must stay fully masked so the visible ends never reveal the whole key.
  if (secret.length <= 12) return "********";
  return `${secret.slice(0, 8)}********${secret.slice(-4)}`;
}

function sendUnauthorized(reply: FastifyReply) {
  return reply.code(401).send({
    error: {
      code: "unauthorized",
      message: "Missing or invalid bearer token.",
    },
  });
}

import { classifyModel } from "@loomic/shared";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";

import type { ProviderConnection } from "../config/env.js";
import {
  type ProviderSettingsPatch,
  type RuntimeProviderConfigStore,
  isHttpUrl,
  modelContextSettingSchema,
} from "../config/runtime-provider-config.js";
import type { RequestAuthenticator } from "../database/user.js";
import { isBuiltinProvider } from "../providers/builtin-registry.js";
import { fetchDeepSeekModels } from "../providers/deepseek/deepseek-adapter.js";
import {
  DEEPSEEK_CONFIG,
  isDeepSeekConnection,
} from "../providers/deepseek/deepseek-config.js";

const updateSchema = z.object({
  providers: z.array(
    z
      .object({
        modelContexts: z
          .record(z.string(), modelContextSettingSchema)
          .optional(),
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
        protocol: z
          .enum(["responses", "chat-completions", "openai-image", "gemini"])
          .optional(),
        capabilities: z.array(z.enum(["chat", "image", "video"])).optional(),
        models: z.array(z.string().trim().min(1)).optional(),
        enabled: z.boolean().optional(),
        webToolsEnabled: z.boolean().optional(),
        apiKey: z.string().trim().min(1).max(4096).optional(),
        clearApiKey: z.boolean().optional(),
      })
      .strict()
      .refine(
        (provider) => !(provider.clearApiKey && provider.apiKey !== undefined),
      ),
  ),
});

const importModelsSchema = z
  .object({ models: z.array(z.string().trim().min(1)).min(1) })
  .strict();

const fetchModelsQuerySchema = z
  .object({ connectionId: z.string().trim().min(1).optional() })
  .strict();

const temporaryConnectionSchema = z
  .object({
    providerId: z
      .string()
      .min(1)
      .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i),
    protocol: z.enum([
      "responses",
      "chat-completions",
      "openai-image",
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

async function fetchModelsFromProvider(
  connection: Pick<ProviderConnection, "protocol" | "baseUrl" | "apiKey"> &
    Partial<Pick<ProviderConnection, "providerId" | "connectionId">>,
) {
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
  try {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${connection.apiKey}`,
        ...(isGemini ? { "x-goog-api-key": connection.apiKey ?? "" } : {}),
      },
      signal,
      redirect: "error",
    });
    if (!response.ok) {
      return { models: [], error: `HTTP ${response.status}` };
    }
    const body = z
      .object({
        data: z.array(z.unknown()).optional(),
        models: z.array(z.unknown()).optional(),
      })
      .parse(await response.json());
    // shortcut: Read one catalog page; follow cursors when a provider requires pagination.
    const entries = body.data ?? body.models;
    if (!entries) return { models: [], error: "Invalid model list response." };
    const models = entries.flatMap((entry) => {
      const id =
        typeof entry === "string"
          ? entry
          : entry && typeof entry === "object" && "id" in entry
            ? entry.id
            : entry && typeof entry === "object" && "name" in entry
              ? entry.name
              : null;
      if (typeof id !== "string") return [];
      const model = isGemini ? id.trim().replace(/^models\//, "") : id.trim();
      return model ? [model] : [];
    });
    return { models };
  } catch {
    return {
      models: [],
      error: signal.aborted
        ? "Request timed out after 10 seconds."
        : "Failed to fetch models. Check the connection URL and API key.",
    };
  }
}

function modelDiscoveryResponse(
  rawModels: string[],
  failures: Array<{ connectionId: string; message: string }>,
) {
  const raw = [...new Set(rawModels)];
  const models = {
    chat: [] as string[],
    image: [] as string[],
    video: [] as string[],
  };
  for (const model of raw) models[classifyModel(model)].push(model);
  for (const category of Object.values(models)) category.sort();
  return { total: raw.length, models, raw, failures };
}

export async function registerProviderSettingsRoutes(
  app: FastifyInstance,
  options: {
    auth: RequestAuthenticator;
    store: RuntimeProviderConfigStore;
    onChange: (connections: ProviderConnection[]) => void;
  },
) {
  app.get("/api/provider-settings", async (request, reply) => {
    const user = await options.auth.authenticate(request);
    if (!user) return sendUnauthorized(reply);
    return reply.send({
      providers: options.store.getConnections().map(publicProvider),
    });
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
          (connection.enabled || isDeepSeekConnection(connection)) &&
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
    const rawModels: string[] = [];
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
    return reply.send(modelDiscoveryResponse(rawModels, failures));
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
      return reply.send(modelDiscoveryResponse(result.models, []));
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
      if (!connection) {
        return reply
          .code(404)
          .send({ message: "Provider connection not found." });
      }
      try {
        const connections = await options.store.update([
          {
            connectionId: connection.connectionId,
            baseUrl: connection.baseUrl,
            models: [...new Set(parsed.data.models)],
          },
        ]);
        options.onChange(connections);
        return reply.send({ providers: connections.map(publicProvider) });
      } catch (error) {
        app.log.error({ err: error }, "Failed to import provider models");
        return reply.code(500).send({ message: "Failed to save models." });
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
            "DeepSeek official provider settings cannot change provider or URL.",
        });
      }

      try {
        const patches = parsed.data.providers as ProviderSettingsPatch[];
        const connections = await options.store.upsert(patches);
        options.onChange(connections);
        return reply.send({ providers: connections.map(publicProvider) });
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
          return reply.code(400).send({ message: error.message });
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
      if (connection && isDeepSeekConnection(connection)) {
        return reply.code(400).send({
          message:
            "DeepSeek is built in and cannot be deleted. Clear its API key to deactivate it.",
        });
      }
      try {
        const connections = await options.store.deleteConnection(
          request.params.connectionId,
        );
        options.onChange(connections);
        return reply.send({ providers: connections.map(publicProvider) });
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
    isBuiltin:
      isBuiltinProvider(provider.providerId) && isDeepSeekConnection(provider),
  };
}

function isValidBuiltinPatch(
  patch: z.infer<typeof updateSchema>["providers"][number],
) {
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

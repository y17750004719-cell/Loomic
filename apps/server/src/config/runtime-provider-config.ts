import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { resolveDataRoot } from "./data-root.js";

import {
  type ModelContext,
  type ModelRules,
  modelContextSchema,
  modelRulesSchema,
} from "@loomic/shared";
import { parse as parseDotenv } from "dotenv";
import { z } from "zod";

import {
  ZHENZHEN_CONFIG,
  ZHENZHEN_CONNECTIONS,
  isZhenzhenConnection,
} from "../providers/zhenzhen/zhenzhen-config.js";
import type { ProviderConnection } from "./env.js";

export function initializeZhenzhenConnections(
  current: ProviderConnection[],
): ProviderConnection[] {
  const next = [...current];
  const sharedKey = current.find(
    (connection) => isZhenzhenConnection(connection) && connection.apiKey,
  )?.apiKey;
  for (const config of ZHENZHEN_CONNECTIONS) {
    const existing = next.find(
      (connection) => connection.connectionId === config.connectionId,
    );
    if (existing) {
      if (!isZhenzhenConnection(existing))
        throw new Error(
          `ZHENZHEN connection ID is already in use: ${config.connectionId}`,
        );
      continue;
    }
    next.push({
      ...config,
      capabilities: [...config.capabilities],
      models: [],
      enabled: false,
      ...(sharedKey ? { apiKey: sharedKey } : {}),
    });
  }
  return next;
}

function synchronizeZhenzhenKeys(
  next: ProviderConnection[],
  patches: ProviderSettingsPatch[],
) {
  const keyPatches = patches.filter(
    (patch) =>
      next.some(
        (connection) =>
          connection.connectionId === patch.connectionId &&
          isZhenzhenConnection(connection),
      ) &&
      (patch.apiKey !== undefined || patch.clearApiKey),
  );
  if (!keyPatches.length) return;
  const keys = new Set(
    keyPatches.map((patch) =>
      patch.clearApiKey ? undefined : patch.apiKey?.trim(),
    ),
  );
  if (keys.size !== 1)
    throw new Error(
      "Invalid provider settings: ZHENZHEN uses one shared API key.",
    );
  const apiKey = [...keys][0];
  for (const [index, connection] of next.entries()) {
    if (!isZhenzhenConnection(connection)) continue;
    if (apiKey) connection.apiKey = apiKey;
    else {
      const { apiKey: _apiKey, ...settings } = connection;
      next[index] = { ...settings, enabled: false };
    }
  }
}

export const modelContextSettingSchema = z.custom<ModelContext>(
  (value) => modelContextSchema.safeParse(value).success,
);

export const modelRulesSettingSchema = z
  .custom<ModelRules>((value) => modelRulesSchema.safeParse(value).success)
  .transform((value) => modelRulesSchema.parse(value));

const providerConnectionSchema = z.object({
  modelRules: modelRulesSettingSchema.optional(),
  modelContexts: z.record(z.string(), modelContextSettingSchema).optional(),
  providerId: z
    .string()
    .min(1)
    .regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i),
  connectionId: z
    .string()
    .min(1)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  protocol: z.enum([
    "responses",
    "chat-completions",
    "openai-image",
    "openai-video",
    "gemini",
  ]),
  baseUrl: z.string().url().refine(isHttpUrl),
  capabilities: z
    .array(z.enum(["chat", "image", "video"]))
    .describe("API capabilities, not the category of each configured model"),
  models: z.array(z.string().min(1)),
  enabled: z.boolean(),
  webToolsEnabled: z.boolean().optional(),
});

const storedConnectionsSchema = z.array(providerConnectionSchema);

export type ProviderSettingsPatch = {
  modelRules?: ProviderConnection["modelRules"];
  modelContexts?: ProviderConnection["modelContexts"];
  connectionId: string;
  baseUrl: string;
  providerId?: string;
  protocol?: ProviderConnection["protocol"];
  capabilities?: ProviderConnection["capabilities"];
  models?: string[];
  enabled?: boolean;
  webToolsEnabled?: boolean | undefined;
  apiKey?: string;
  clearApiKey?: boolean;
};

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

export function createRuntimeProviderConfigStore(
  directory = resolveDataRoot(),
) {
  const configFile = join(directory, "provider_connections.json");
  const envFile = join(directory, ".env");
  let connections: ProviderConnection[] = [];

  async function readEnv(): Promise<string> {
    try {
      return await fs.readFile(envFile, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    }
  }

  async function writeEnv(updates: Record<string, string | undefined>) {
    const lines = (await readEnv()).split(/\r?\n/);
    const seen = new Set<string>();
    const nextLines = lines.flatMap((line) => {
      const match = line.match(
        /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/,
      );
      const key = match?.[1];
      if (!key || !(key in updates)) return [line];
      if (seen.has(key) || updates[key] === undefined) return [];
      seen.add(key);
      return [`${key}=${JSON.stringify(updates[key])}`];
    });

    for (const [key, value] of Object.entries(updates)) {
      if (!seen.has(key) && value !== undefined) {
        nextLines.push(`${key}=${JSON.stringify(value)}`);
      }
    }
    await atomicWrite(envFile, nextLines.join("\n"), 0o600);
  }

  async function readConnections(): Promise<ProviderConnection[]> {
    const content = await fs.readFile(configFile, "utf8");
    const stored = storedConnectionsSchema.parse(JSON.parse(content));
    const envText = await readEnv();
    const envKeys = parseDotenv(envText);
    await fs.chmod(envFile, 0o600);
    return stored.map((connection) => {
      const apiKey =
        envKeys[apiKeyEnvName(connection)] ??
        (isZhenzhenConnection(connection)
          ? envKeys[apiKeyEnvName(ZHENZHEN_CONFIG)]
          : undefined);
      return { ...connection, ...(apiKey ? { apiKey } : {}) };
    });
  }

  async function writeConnections(next: ProviderConnection[]) {
    const stored = storedConnectionsSchema.parse(
      next.map(({ apiKey: _apiKey, ...connection }) => connection),
    );
    const allConnections = new Map(
      [...connections, ...next].map((connection) => [
        apiKeyEnvName(connection),
        connection,
      ]),
    );
    const nextByKey = new Map(
      next.map((connection) => [apiKeyEnvName(connection), connection]),
    );
    const keyUpdates = Object.fromEntries(
      [...allConnections].map(([key]) => [key, nextByKey.get(key)?.apiKey]),
    );
    await fs.mkdir(directory, { recursive: true });
    await writeEnv(keyUpdates);
    await atomicWrite(configFile, `${JSON.stringify(stored, null, 2)}\n`);
  }

  return {
    async initialize(baseConnections: ProviderConnection[]) {
      await fs.mkdir(directory, { recursive: true });
      try {
        await fs.access(configFile);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        await writeConnections(baseConnections);
      }
      await writeEnv({});
      connections = await readConnections();
      const expanded = initializeZhenzhenConnections(connections);
      if (expanded.length !== connections.length) {
        await fs
          .copyFile(configFile, `${configFile}.before-zhenzhen-chat-video`, 1)
          .catch((error: NodeJS.ErrnoException) => {
            if (error.code !== "EEXIST") throw error;
          });
        await writeConnections(expanded);
        connections = expanded;
      }
      return this.getConnections();
    },

    async reload() {
      connections = await readConnections();
      return this.getConnections();
    },

    getConnections() {
      return connections.map((connection) => ({
        ...connection,
        capabilities: [...connection.capabilities],
        models: [...connection.models],
        ...(connection.modelRules
          ? { modelRules: structuredClone(connection.modelRules) }
          : {}),
      }));
    },

    getActiveConnections() {
      return this.getConnections().filter(
        (connection) =>
          connection.apiKey &&
          ((connection.enabled && connection.models.length > 0) ||
            connection.webToolsEnabled),
      );
    },

    async update(patches: ProviderSettingsPatch[]) {
      const ids = new Set<string>();
      const next = this.getConnections();
      for (const patch of patches) {
        if (
          patch.modelRules &&
          !modelRulesSchema.safeParse(patch.modelRules).success
        )
          throw new Error("Invalid provider settings: model rules.");
        if (
          patch.modelContexts &&
          !providerConnectionSchema.shape.modelContexts.safeParse(
            patch.modelContexts,
          ).success
        )
          throw new Error("Invalid provider settings: model contexts.");
        if (
          ids.has(patch.connectionId) ||
          !isHttpUrl(patch.baseUrl) ||
          (patch.providerId !== undefined &&
            !providerConnectionSchema.shape.providerId.safeParse(
              patch.providerId,
            ).success) ||
          (patch.protocol !== undefined &&
            !providerConnectionSchema.shape.protocol.safeParse(patch.protocol)
              .success) ||
          (patch.capabilities !== undefined &&
            !providerConnectionSchema.shape.capabilities.safeParse(
              patch.capabilities,
            ).success) ||
          (patch.models !== undefined && !Array.isArray(patch.models)) ||
          patch.models?.some((model) => !model.trim()) ||
          (patch.webToolsEnabled !== undefined &&
            !providerConnectionSchema.shape.webToolsEnabled.safeParse(
              patch.webToolsEnabled,
            ).success) ||
          (patch.apiKey !== undefined &&
            (!patch.apiKey.trim() || /[\r\n]/.test(patch.apiKey))) ||
          (patch.clearApiKey && patch.apiKey !== undefined)
        ) {
          throw new Error("Invalid provider settings.");
        }
        ids.add(patch.connectionId);
        const index = next.findIndex(
          (item) => item.connectionId === patch.connectionId,
        );
        const connection = next[index];
        if (!connection) throw new Error("Unknown provider connection.");
        if (patch.clearApiKey) {
          const { apiKey, ...settings } = connection;
          void apiKey;
          next[index] = {
            ...settings,
            baseUrl: patch.baseUrl,
            ...(patch.providerId ? { providerId: patch.providerId } : {}),
            ...(patch.protocol ? { protocol: patch.protocol } : {}),
            ...(patch.capabilities ? { capabilities: patch.capabilities } : {}),
            ...(patch.models ? { models: patch.models } : {}),
            ...(patch.modelRules
              ? { modelRules: modelRulesSchema.parse(patch.modelRules) }
              : {}),
            ...(patch.modelContexts
              ? { modelContexts: patch.modelContexts }
              : {}),
            ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
            ...(patch.webToolsEnabled !== undefined
              ? { webToolsEnabled: patch.webToolsEnabled }
              : {}),
          };
        } else {
          next[index] = {
            ...connection,
            baseUrl: patch.baseUrl,
            ...(patch.providerId ? { providerId: patch.providerId } : {}),
            ...(patch.protocol ? { protocol: patch.protocol } : {}),
            ...(patch.capabilities ? { capabilities: patch.capabilities } : {}),
            ...(patch.models ? { models: patch.models } : {}),
            ...(patch.modelRules
              ? { modelRules: modelRulesSchema.parse(patch.modelRules) }
              : {}),
            ...(patch.modelContexts
              ? { modelContexts: patch.modelContexts }
              : {}),
            ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
            ...(patch.webToolsEnabled !== undefined
              ? { webToolsEnabled: patch.webToolsEnabled }
              : {}),
            ...(patch.apiKey !== undefined
              ? { apiKey: patch.apiKey.trim() }
              : {}),
          };
        }
      }
      synchronizeZhenzhenKeys(next, patches);
      await writeConnections(next);
      connections = next;
      return this.getConnections();
    },

    async upsert(patches: ProviderSettingsPatch[]) {
      const ids = new Set<string>();
      const next = this.getConnections();
      for (const patch of patches) {
        if (
          patch.modelRules &&
          !modelRulesSchema.safeParse(patch.modelRules).success
        )
          throw new Error("Invalid provider settings: model rules.");
        if (
          patch.modelContexts &&
          !providerConnectionSchema.shape.modelContexts.safeParse(
            patch.modelContexts,
          ).success
        )
          throw new Error("Invalid provider settings: model contexts.");
        if (ids.has(patch.connectionId) || !isValidPatch(patch)) {
          throw new Error("Invalid provider settings.");
        }
        ids.add(patch.connectionId);
        const index = next.findIndex(
          (item) => item.connectionId === patch.connectionId,
        );
        if (index === -1) {
          if (!patch.providerId || !patch.protocol) {
            throw new Error(
              "New provider connection requires providerId and protocol.",
            );
          }
          next.push({
            providerId: patch.providerId,
            connectionId: patch.connectionId,
            protocol: patch.protocol,
            baseUrl: patch.baseUrl,
            capabilities:
              patch.capabilities ?? defaultCapabilities(patch.protocol),
            models: patch.models ?? [],
            ...(patch.modelRules
              ? { modelRules: modelRulesSchema.parse(patch.modelRules) }
              : {}),
            ...(patch.modelContexts
              ? { modelContexts: patch.modelContexts }
              : {}),
            enabled: patch.enabled ?? true,
            ...(patch.webToolsEnabled !== undefined
              ? { webToolsEnabled: patch.webToolsEnabled }
              : {}),
            ...(patch.apiKey ? { apiKey: patch.apiKey.trim() } : {}),
          });
          continue;
        }
        const current = next[index];
        if (!current) throw new Error("Provider connection not found.");
        if (patch.clearApiKey) {
          const { apiKey: _apiKey, ...settings } = current;
          next[index] = {
            ...settings,
            baseUrl: patch.baseUrl,
            ...(patch.providerId ? { providerId: patch.providerId } : {}),
            ...(patch.protocol ? { protocol: patch.protocol } : {}),
            ...(patch.capabilities ? { capabilities: patch.capabilities } : {}),
            ...(patch.models ? { models: patch.models } : {}),
            ...(patch.modelRules
              ? { modelRules: modelRulesSchema.parse(patch.modelRules) }
              : {}),
            ...(patch.modelContexts
              ? { modelContexts: patch.modelContexts }
              : {}),
            ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
            ...(patch.webToolsEnabled !== undefined
              ? { webToolsEnabled: patch.webToolsEnabled }
              : {}),
          };
        } else {
          next[index] = {
            ...current,
            baseUrl: patch.baseUrl,
            ...(patch.providerId ? { providerId: patch.providerId } : {}),
            ...(patch.protocol ? { protocol: patch.protocol } : {}),
            ...(patch.capabilities ? { capabilities: patch.capabilities } : {}),
            ...(patch.models ? { models: patch.models } : {}),
            ...(patch.modelRules
              ? { modelRules: modelRulesSchema.parse(patch.modelRules) }
              : {}),
            ...(patch.modelContexts
              ? { modelContexts: patch.modelContexts }
              : {}),
            ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
            ...(patch.webToolsEnabled !== undefined
              ? { webToolsEnabled: patch.webToolsEnabled }
              : {}),
            ...(patch.apiKey !== undefined
              ? { apiKey: patch.apiKey.trim() }
              : {}),
          };
        }
      }
      storedConnectionsSchema.parse(
        next.map(({ apiKey: _apiKey, ...connection }) => connection),
      );
      synchronizeZhenzhenKeys(next, patches);
      await writeConnections(next);
      connections = next;
      return this.getConnections();
    },

    async addConnection(connection: ProviderConnection) {
      if (
        connections.some(
          (item) => item.connectionId === connection.connectionId,
        )
      ) {
        throw new Error("Connection already exists.");
      }
      const parsed = providerConnectionSchema.safeParse(connection);
      if (!parsed.success) throw new Error("Invalid provider connection.");
      const next = [...connections, connection];
      await writeConnections(next);
      connections = next;
      return this.getConnections();
    },

    async deleteConnection(connectionId: string) {
      const next = connections.filter(
        (connection) => connection.connectionId !== connectionId,
      );
      if (next.length === connections.length) {
        throw new Error("Provider connection not found.");
      }
      await writeConnections(next);
      connections = next;
      return this.getConnections();
    },
  };
}

export type RuntimeProviderConfigStore = ReturnType<
  typeof createRuntimeProviderConfigStore
>;

function apiKeyEnvName(
  connection: Pick<ProviderConnection, "providerId" | "connectionId">,
) {
  const provider = connection.providerId
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_");
  const id = connection.connectionId.toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  return `LOOMIC_PROVIDER_${provider}_${id}_API_KEY`;
}

function defaultCapabilities(
  protocol: ProviderSettingsPatch["protocol"],
): ProviderConnection["capabilities"] {
  return protocol === "openai-image"
    ? ["image"]
    : protocol === "openai-video"
      ? ["video"]
      : ["chat"];
}

function isValidPatch(patch: ProviderSettingsPatch) {
  return (
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(patch.connectionId) &&
    isHttpUrl(patch.baseUrl) &&
    (!patch.providerId ||
      /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(patch.providerId)) &&
    (!patch.protocol ||
      [
        "responses",
        "chat-completions",
        "openai-image",
        "openai-video",
        "gemini",
      ].includes(patch.protocol)) &&
    (!patch.capabilities ||
      (patch.capabilities.length > 0 &&
        patch.capabilities.every((capability) =>
          ["chat", "image", "video"].includes(capability),
        ))) &&
    (!patch.models || patch.models.every((model) => model.trim().length > 0)) &&
    (patch.webToolsEnabled === undefined ||
      typeof patch.webToolsEnabled === "boolean") &&
    !(patch.clearApiKey && patch.apiKey !== undefined) &&
    (patch.apiKey === undefined ||
      (patch.apiKey.trim().length > 0 && !/[\r\n]/.test(patch.apiKey)))
  );
}

async function atomicWrite(filePath: string, contents: string, mode?: number) {
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(tempPath, contents, { encoding: "utf8", mode });
    if (mode !== undefined) await fs.chmod(tempPath, mode);
    await fs.rename(tempPath, filePath);
  } catch (error) {
    await fs.rm(tempPath, { force: true });
    throw error;
  }
}

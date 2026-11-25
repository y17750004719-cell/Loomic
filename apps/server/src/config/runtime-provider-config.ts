import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { resolveDataRoot } from "./data-root.js";

import {
  type ModelContext,
  type ModelRules,
  modelContextSchema,
  modelRulesSchema,
  normalizeProviderEnvKey,
  validateCustomProviderId,
} from "@loomic/shared";
import { parse as parseDotenv } from "dotenv";
import { z } from "zod";

import {
  getProtocolDescriptor,
  getProviderAddon,
  initializeAddonConnections,
  isKnownProviderProtocol,
  providerAddons,
} from "../addons/registry.js";
import {
  getBuiltinProviders,
  isBuiltinConnection,
} from "../providers/builtin-registry.js";
import { structuredLogger } from "../utils/structured-logger.js";
import type { ProviderConnection } from "./env.js";

export { initializeAddonConnections as initializeZhenzhenConnections } from "../addons/registry.js";

export const modelContextSettingSchema = z.custom<ModelContext>(
  (value) => modelContextSchema.safeParse(value).success,
);

export const modelRulesSettingSchema = z
  .custom<ModelRules>((value) => modelRulesSchema.safeParse(value).success)
  .transform((value) => modelRulesSchema.parse(value));

const providerConnectionSchema = z.object({
  displayName: z.string().max(120).optional(),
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
  protocol: z.string().min(1).max(64),
  baseUrl: z.string().url().refine(isHttpUrl),
  capabilities: z
    .array(z.enum(["chat", "image", "video", "workflow"]))
    .describe("API capabilities, not the category of each configured model"),
  models: z.array(z.string().min(1)),
  enabled: z.boolean(),
  webToolsEnabled: z.boolean().optional(),
});

const storedConnectionsSchema = z.array(providerConnectionSchema);

export type ProviderSettingsPatch = {
  displayName?: string | undefined;
  modelRules?: ProviderConnection["modelRules"];
  modelContexts?: ProviderConnection["modelContexts"];
  connectionId: string;
  baseUrl: string;
  providerId?: string | undefined;
  protocol?: ProviderConnection["protocol"] | undefined;
  capabilities?: ProviderConnection["capabilities"] | undefined;
  models?: string[] | undefined;
  enabled?: boolean | undefined;
  webToolsEnabled?: boolean | undefined;
  apiKey?: string | undefined;
  clearApiKey?: boolean | undefined;
};

export type NewProviderConnection = Omit<
  ProviderSettingsPatch,
  "connectionId" | "clearApiKey"
> &
  Pick<ProviderConnection, "protocol"> & {
    connectionId?: string | undefined;
    providerId: string;
    newProvider?: boolean | undefined;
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
  const addonsFile = join(directory, "addons.json");
  const envFile = join(directory, ".env");
  let connections: ProviderConnection[] = [];
  let addonStates: Record<string, boolean> = {};
  let addonWrite = Promise.resolve();
  // The API server owns writes. Keep each read/modify/write together for concurrent requests.
  let connectionWrite = Promise.resolve();

  function writeConnectionSettings<T>(apply: () => Promise<T>) {
    const write = connectionWrite.then(apply);
    connectionWrite = write.then(
      () => {},
      () => {},
    );
    return write;
  }

  async function readAddonStates() {
    try {
      return z
        .record(z.string(), z.boolean())
        .parse(JSON.parse(await fs.readFile(addonsFile, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }

  async function readEnv(): Promise<string> {
    try {
      return await fs.readFile(envFile, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw error;
    }
  }

  async function writeEnv(
    updates: Record<string, string | undefined>,
    previous: string,
  ) {
    const lines = previous.split(/\r?\n/);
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

  async function readConnections(
    readOnly = false,
  ): Promise<ProviderConnection[]> {
    const content = await fs.readFile(configFile, "utf8");
    const stored = storedConnectionsSchema.parse(JSON.parse(content));
    for (const connection of stored) {
      if (readOnly || isKnownProviderProtocol(connection.protocol)) continue;
      structuredLogger.warn("provider_connection_unknown_protocol_disabled", {
        connectionId: connection.connectionId,
        providerId: connection.providerId,
        protocol: connection.protocol,
      });
    }
    const envText = await readEnv();
    const envKeys = parseDotenv(envText);
    if (!readOnly) await fs.chmod(envFile, 0o600);
    return stored.map((connection) => {
      const apiKey =
        envKeys[apiKeyEnvName(connection)] ??
        providerAddons
          .map((addon) =>
            "keySource" in addon ? addon.keySource(connection) : undefined,
          )
          .filter((source) => source !== undefined)
          .map((source) => envKeys[apiKeyEnvName(source)])[0];
      return { ...connection, ...(apiKey ? { apiKey } : {}) };
    });
  }

  async function writeConnections(next: ProviderConnection[]) {
    if (
      next.some(
        (connection) =>
          connection.enabled &&
          !isKnownProviderProtocol(connection.protocol) &&
          !connections.some(
            (stored) =>
              stored.enabled &&
              stored.protocol === connection.protocol &&
              stored.connectionId === connection.connectionId,
          ),
      )
    ) {
      throw new Error(
        "Cannot enable a provider connection with an unknown protocol.",
      );
    }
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
    const previousEnv = await readEnv();
    await writeEnv(keyUpdates, previousEnv);
    try {
      await atomicWrite(configFile, `${JSON.stringify(stored, null, 2)}\n`);
    } catch (error) {
      await atomicWrite(envFile, previousEnv, 0o600);
      throw error;
    }
  }

  return {
    async inspectActiveConnections(baseConnections: ProviderConnection[]) {
      // The launcher must use the runtime parser without creating files or changing permissions.
      const [stored, states] = await Promise.all([
        readConnections(true).catch((error: unknown) => {
          if ((error as NodeJS.ErrnoException).code === "ENOENT")
            return baseConnections;
          throw error;
        }),
        readAddonStates(),
      ]);
      connections = initializeAddonConnections(stored);
      addonStates = states;
      return this.getActiveConnections();
    },

    async initialize(baseConnections: ProviderConnection[]) {
      await fs.mkdir(directory, { recursive: true });
      try {
        await fs.access(configFile);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        await writeConnections(baseConnections);
      }
      await fs
        .writeFile(envFile, "", { flag: "wx", mode: 0o600 })
        .catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "EEXIST") throw error;
        });
      connections = await readConnections();
      addonStates = await readAddonStates();
      const expanded = initializeAddonConnections(connections);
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
      const [nextConnections, nextAddonStates] = await Promise.all([
        readConnections(),
        readAddonStates(),
      ]);
      connections = nextConnections;
      addonStates = nextAddonStates;
      return this.getConnections();
    },

    isAddonEnabled(id: string) {
      return addonStates[id] !== false;
    },

    isConnectionEnabled(connection: ProviderConnection) {
      if (!isKnownProviderProtocol(connection.protocol)) return false;
      const addon = getProviderAddon(connection);
      return !addon || this.isAddonEnabled(addon.manifest.id);
    },

    setAddonEnabled(id: string, enabled: boolean) {
      if (
        !providerAddons.some((addon) => addon.manifest.id === id) ||
        typeof enabled !== "boolean"
      )
        return Promise.reject(new Error("Invalid add-on settings."));
      const write = addonWrite.then(async () => {
        const next = { ...addonStates, [id]: enabled };
        await atomicWrite(addonsFile, `${JSON.stringify(next, null, 2)}\n`);
        addonStates = next;
      });
      addonWrite = write.catch(() => {});
      return write;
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

    getActiveConnections(includeDisabledAddons = false) {
      return this.getConnections().filter(
        (connection) =>
          (includeDisabledAddons
            ? isKnownProviderProtocol(connection.protocol)
            : this.isConnectionEnabled(connection)) &&
          connection.apiKey &&
          ((connection.enabled &&
            (connection.models.length > 0 ||
              getProtocolDescriptor(connection.protocol)?.requiresModels ===
                false)) ||
            connection.webToolsEnabled),
      );
    },

    update(patches: ProviderSettingsPatch[]) {
      return writeConnectionSettings(async () => {
        const ids = new Set<string>();
        const next = this.getConnections();
        for (const patch of patches) {
          validatePatch(patch);
          if (ids.has(patch.connectionId))
            throw new Error("Invalid provider settings.");
          ids.add(patch.connectionId);
          const index = next.findIndex(
            (item) => item.connectionId === patch.connectionId,
          );
          const current = next[index];
          if (!current) {
            // Fixed built-in IDs already use PUT to provision their first configuration.
            if (
              !patch.providerId ||
              !patch.protocol ||
              !isBuiltinConnection({
                providerId: patch.providerId,
                connectionId: patch.connectionId,
              })
            )
              throw new Error("Unknown provider connection.");
            next.push(
              newConnection({
                ...patch,
                providerId: patch.providerId,
                protocol: patch.protocol,
              }),
            );
            continue;
          }
          if (
            patch.providerId !== undefined &&
            patch.providerId !== current.providerId
          )
            throw new Error(
              "Invalid provider settings: provider ID cannot be changed.",
            );
          const updated = {
            ...current,
            baseUrl: patch.baseUrl,
            ...(patch.displayName !== undefined
              ? { displayName: patch.displayName.trim() }
              : {}),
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
          if (patch.clearApiKey) {
            const { apiKey: _cleared, ...withoutKey } = updated;
            next[index] = withoutKey;
          } else next[index] = updated;
        }
        for (const addon of providerAddons)
          if ("synchronizeKeys" in addon)
            addon.synchronizeKeys(
              next as Parameters<typeof addon.synchronizeKeys>[0],
              patches.map(({ connectionId, apiKey, clearApiKey }) => ({
                connectionId,
                apiKey,
                ...(clearApiKey ? { clearApiKey } : {}),
              })),
            );
        await writeConnections(next);
        connections = next;
        return this.getConnections();
      });
    },

    createConnection(input: NewProviderConnection) {
      return writeConnectionSettings(async () => {
        const providerId = input.providerId?.trim();
        const customGroups = connections.filter(
          (item) => !isBuiltinConnection(item),
        );
        const exactGroup = customGroups.filter(
          (item) => item.providerId === providerId,
        );
        const normalizedGroup = customGroups.filter(
          (item) =>
            normalizeProviderEnvKey(item.providerId) ===
            normalizeProviderEnvKey(providerId ?? ""),
        );
        const existingLegacyGroup =
          /^conn-[0-9a-f-]+$/i.test(providerId ?? "") && exactGroup.length > 0;
        const newProvider = input.newProvider ?? exactGroup.length === 0;
        const invalidId = validateCustomProviderId(
          providerId ?? "",
          getBuiltinProviders().map((item) => item.providerId),
          existingLegacyGroup,
        );
        if (invalidId)
          throw new Error(`Invalid provider settings: ${invalidId}`);
        const requestedId = input.connectionId;
        if (
          requestedId !== undefined &&
          !/^conn-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
            requestedId,
          )
        ) {
          throw new Error(
            "Invalid provider settings: invalid system connection ID.",
          );
        }
        const savedById = requestedId
          ? connections.find((item) => item.connectionId === requestedId)
          : undefined;
        if (savedById && requestedId && savedById.providerId === providerId) {
          const patch = { ...input, providerId, connectionId: requestedId };
          validatePatch(patch);
          const connection = newConnection(patch);
          if (isDeepStrictEqual(savedById, connection))
            return { connection: savedById, created: false };
          throw new Error(
            "Connection ID is already in use. Close and reopen the new connection form to get another ID.",
          );
        }
        if (
          newProvider
            ? normalizedGroup.length > 0
            : normalizedGroup.some((item) => item.providerId !== providerId)
        )
          throw new Error(
            `Provider ID is already in use: ${normalizedGroup[0]?.providerId}`,
          );
        if (!newProvider && exactGroup.length === 0) {
          if (normalizedGroup.length > 0)
            throw new Error(
              `Provider ID is already in use: ${normalizedGroup[0]?.providerId}`,
            );
          throw new Error("Unknown provider ID. Create the provider first.");
        }
        const envKeys = parseDotenv(await readEnv());
        const occupiedKeys = new Set(connections.map(apiKeyEnvName));
        for (
          let attempt = 0;
          attempt < (requestedId === undefined ? 5 : 1);
          attempt++
        ) {
          const connectionId = requestedId ?? `conn-${randomUUID()}`;
          const patch = {
            ...input,
            providerId,
            connectionId,
          };
          validatePatch(patch);
          const connection = newConnection(patch);
          const saved = connections.find(
            (item) => item.connectionId === connectionId,
          );
          const envKey = apiKeyEnvName(connection);
          if (
            saved ||
            occupiedKeys.has(envKey) ||
            Object.hasOwn(envKeys, envKey)
          ) {
            if (requestedId === undefined) continue;
            if (saved && isDeepStrictEqual(saved, connection)) {
              return { connection: saved, created: false };
            }
            throw new Error(
              "Connection ID is already in use. Close and reopen the new connection form to get another ID.",
            );
          }
          const next = [...connections, connection];
          await writeConnections(next);
          connections = next;
          return { connection, created: true };
        }
        throw new Error(
          "Could not allocate a provider connection ID. Try again.",
        );
      });
    },

    deleteConnection(connectionId: string) {
      return writeConnectionSettings(async () => {
        const next = connections.filter(
          (connection) => connection.connectionId !== connectionId,
        );
        if (next.length === connections.length) {
          throw new Error("Provider connection not found.");
        }
        await writeConnections(next);
        connections = next;
        return this.getConnections();
      });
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

function newConnection(
  patch: NewProviderConnection &
    Pick<ProviderConnection, "connectionId" | "providerId">,
): ProviderConnection {
  const { apiKey, displayName, modelRules, ...settings } = patch;
  return {
    providerId: settings.providerId,
    connectionId: settings.connectionId,
    protocol: settings.protocol,
    baseUrl: settings.baseUrl,
    capabilities:
      settings.capabilities ?? defaultCapabilities(settings.protocol),
    models: settings.models ?? [],
    enabled: settings.enabled ?? true,
    ...(displayName?.trim() ? { displayName: displayName.trim() } : {}),
    ...(modelRules ? { modelRules: modelRulesSchema.parse(modelRules) } : {}),
    ...(settings.modelContexts
      ? { modelContexts: settings.modelContexts }
      : {}),
    ...(settings.webToolsEnabled !== undefined
      ? { webToolsEnabled: settings.webToolsEnabled }
      : {}),
    ...(apiKey ? { apiKey: apiKey.trim() } : {}),
  };
}

function validatePatch(patch: ProviderSettingsPatch) {
  if (
    !providerConnectionSchema.shape.modelRules.safeParse(patch.modelRules)
      .success
  )
    throw new Error("Invalid provider settings: model rules.");
  if (
    !providerConnectionSchema.shape.modelContexts.safeParse(patch.modelContexts)
      .success
  )
    throw new Error("Invalid provider settings: model contexts.");
  if (!isValidPatch(patch)) throw new Error("Invalid provider settings.");
}

function isValidPatch(patch: ProviderSettingsPatch) {
  return (
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(patch.connectionId) &&
    isHttpUrl(patch.baseUrl) &&
    providerConnectionSchema.shape.displayName.safeParse(patch.displayName)
      .success &&
    (!patch.providerId ||
      /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(patch.providerId)) &&
    (!patch.protocol || isKnownProviderProtocol(patch.protocol)) &&
    (!patch.capabilities ||
      (patch.capabilities.length > 0 &&
        patch.capabilities.every((capability) =>
          ["chat", "image", "video", "workflow"].includes(capability),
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

import { defineProviderPlugins } from "@loomic/addon-sdk";
import type { AddonConnection } from "@loomic/addon-sdk";
import { classifyConnectionModel } from "@loomic/shared";
import { GenerationError } from "../generation/utils.js";
import { discoveredProviderAddons } from "./generated.js";
// This is the only build-time provider registration list. Both server and worker use it.
export const providerAddons = defineProviderPlugins(discoveredProviderAddons);
export function getProviderAddon(
  connection: Pick<AddonConnection, "providerId" | "connectionId">,
) {
  return providerAddons.find((addon) => addon.ownsConnection(connection));
}
export function getImageAddon(model: unknown) {
  return providerAddons.find((addon) => addon.ownsImage(model));
}
/** Translate provider errors at the host boundary; provider code never imports host errors. */
export function bridgeAddon<T extends { name: string }>(provider: T): T {
  return new Proxy(provider, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        const map = (error: unknown): never => {
          if (
            error instanceof Error &&
            "code" in error &&
            typeof error.code === "string"
          )
            throw new GenerationError(target.name, error.code, error.message);
          throw error;
        };
        try {
          const result = value.apply(target, args);
          return result instanceof Promise ? result.catch(map) : result;
        } catch (error) {
          return map(error);
        }
      };
    },
  });
}

export function initializeAddonConnections(
  connections: import("../config/env.js").ProviderConnection[],
) {
  return providerAddons.reduce(
    (current, addon) => addon.initializeConnections(current),
    connections,
  );
}

export function normalizeAddonImageOptions(
  input: unknown,
  snakeCase = false,
): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const addon = getImageAddon((input as Record<string, unknown>).model);
  return addon
    ? snakeCase
      ? addon.normalizeImageJobOptions(input)
      : addon.normalizeImageOptions(input)
    : input;
}

export function getVideoAddon(model: unknown) {
  return providerAddons.find((addon) => addon.ownsVideo(model));
}

export function classifyProviderModel(
  connection: Pick<
    import("../config/env.js").ProviderConnection,
    "providerId" | "connectionId" | "modelRules"
  >,
  model: string,
) {
  return (
    getProviderAddon(connection)?.classifyModel(model) ??
    classifyConnectionModel(model, connection.modelRules)
  );
}

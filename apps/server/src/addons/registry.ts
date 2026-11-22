import { defineProviderPlugins } from "@loomic/addon-sdk";
import type {
  AddonConnection,
  ImageActionDescriptor,
  NodeDescriptor,
  ProtocolDescriptor,
} from "@loomic/addon-sdk";
import { classifyConnectionModel } from "@loomic/shared";
import type { FastifyInstance } from "fastify";
import { registerExecutor } from "../features/jobs/job-executor.js";
import { GenerationError } from "../generation/utils.js";
import { discoveredProviderAddons } from "./generated.js";
// This is the only build-time provider registration list. Both server and worker use it.
export const providerAddons = defineProviderPlugins(discoveredProviderAddons);
export const imageActionDescriptors: readonly ImageActionDescriptor[] =
  providerAddons.flatMap((addon) =>
    "imageAction" in addon ? [addon.imageAction] : [],
  );
const builtinProtocols = new Set([
  "responses",
  "chat-completions",
  "openai-image",
  "openai-video",
  "gemini",
]);
export function isKnownProviderProtocol(protocol: string) {
  return (
    builtinProtocols.has(protocol) ||
    providerAddons.some((addon) =>
      (addon as { protocols?: readonly ProtocolDescriptor[] }).protocols?.some(
        (descriptor) => descriptor.protocol === protocol,
      ),
    )
  );
}
export function getProtocolDescriptor(protocol: string) {
  return providerAddons
    .flatMap(
      (addon) =>
        (addon as { protocols?: readonly ProtocolDescriptor[] }).protocols ??
        [],
    )
    .find((descriptor) => descriptor.protocol === protocol);
}
const builtinNodeDescriptors: readonly NodeDescriptor[] = [
  { type: "image-input", produces: "image", maxInputs: 0 },
  {
    type: "image-generator",
    jobType: "image_generation",
    produces: "image",
    maxInputs: 14,
  },
  {
    type: "video-generator",
    jobType: "video_generation",
    produces: "video",
    maxInputs: 2,
  },
  { type: "image-preview", produces: "none", maxInputs: 1 },
];
export function getNodeDescriptors(): readonly NodeDescriptor[] {
  return [
    ...builtinNodeDescriptors,
    ...providerAddons.flatMap(
      (addon) => (addon as { nodes?: readonly NodeDescriptor[] }).nodes ?? [],
    ),
  ];
}

export function registerProviderAddonRoutes<TOptions>(
  app: FastifyInstance,
  options: TOptions,
) {
  for (const addon of providerAddons)
    if ("registerRoutes" in addon)
      (
        addon.registerRoutes as (
          app: FastifyInstance,
          options: TOptions,
        ) => unknown
      )(app, options);
}

export function registerProviderAddonExecutors() {
  for (const addon of providerAddons)
    if ("registerExecutors" in addon)
      (addon.registerExecutors as (register: typeof registerExecutor) => void)(
        registerExecutor,
      );
}

export function getProviderAddon(
  connection: Pick<AddonConnection, "providerId" | "connectionId">,
) {
  return providerAddons.find((addon) => addon.ownsConnection(connection));
}
const mediaAddons = providerAddons.filter((addon) => "ownsImage" in addon);
export function getImageAddon(model: unknown) {
  return mediaAddons.find((addon) => addon.ownsImage(model));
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
  return providerAddons.reduce((current, addon) => {
    const initialize = addon.initializeConnections as (
      connections: typeof current,
    ) => typeof current;
    return initialize(current);
  }, connections);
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
  return mediaAddons.find((addon) => addon.ownsVideo(model));
}

export function classifyProviderModel(
  connection: Pick<
    import("../config/env.js").ProviderConnection,
    "providerId" | "connectionId" | "modelRules"
  >,
  model: string,
) {
  return (
    mediaAddons
      .find((addon) => addon.ownsConnection(connection))
      ?.classifyModel(model) ??
    classifyConnectionModel(model, connection.modelRules)
  );
}

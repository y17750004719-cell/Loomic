import { getProviderAddon, providerAddons } from "../addons/registry.js";
import {
  DEEPSEEK_CONFIG,
  isDeepSeekConnection,
} from "./deepseek/deepseek-config.js";

export type BuiltinProviderDefinition = {
  providerId: string;
  displayName: string;
  description: string;
};

const BUILTIN_PROVIDERS: BuiltinProviderDefinition[] = [
  {
    providerId: DEEPSEEK_CONFIG.providerId,
    displayName: "DeepSeek",
    description: "DeepSeek official API",
  },
  ...providerAddons.map((addon) => addon.builtin),
];

export function isBuiltinConnection(connection: {
  providerId: string;
  connectionId: string;
}) {
  return (
    isDeepSeekConnection(connection) || Boolean(getProviderAddon(connection))
  );
}

export function getBuiltinProviders() {
  return BUILTIN_PROVIDERS.map((provider) => ({ ...provider }));
}

export function isBuiltinProvider(providerId: string) {
  return BUILTIN_PROVIDERS.some(
    (provider) => provider.providerId === providerId,
  );
}

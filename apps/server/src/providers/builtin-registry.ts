import { DEEPSEEK_CONFIG } from "./deepseek/deepseek-config.js";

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
];

export function getBuiltinProviders() {
  return BUILTIN_PROVIDERS.map((provider) => ({ ...provider }));
}

export function isBuiltinProvider(providerId: string) {
  return BUILTIN_PROVIDERS.some(
    (provider) => provider.providerId === providerId,
  );
}

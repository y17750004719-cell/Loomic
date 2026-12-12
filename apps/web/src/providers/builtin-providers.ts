import { providerAddons } from "./addons";
export const BUILTIN_PROVIDERS = [
  {
    key: "builtin:deepseek",
    providerId: "deepseek",
    connectionId: "deepseek-official",
    displayName: "DeepSeek",
    description: "DeepSeek official API",
    baseUrl: "https://api.deepseek.com",
    protocol: "responses" as const,
    capabilities: ["chat"] as const,
  },
  ...providerAddons.map((addon) => addon.builtin),
] as const;

export const DEEPSEEK_BUILTIN_KEY = "builtin:deepseek";

export function customProviderKey(providerId: string) {
  return `custom:${providerId}`;
}

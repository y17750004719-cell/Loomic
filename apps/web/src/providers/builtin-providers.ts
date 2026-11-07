export const BUILTIN_PROVIDERS = [
  {
    providerId: "deepseek",
    connectionId: "deepseek-official",
    displayName: "DeepSeek",
    description: "DeepSeek official API",
    baseUrl: "https://api.deepseek.com",
    protocol: "responses" as const,
    capabilities: ["chat"] as const,
  },
] as const;

export const DEEPSEEK_BUILTIN_KEY = "builtin:deepseek";

export function customProviderKey(providerId: string) {
  return `custom:${providerId}`;
}

export const ZHENZHEN_BUILTIN_PROVIDER = {
  key: "builtin:zhenzhen",
  providerId: "ZHENZHEN",
  connectionId: "z-image",
  displayName: "ZHENZHEN",
  description: "ZHENZHEN asynchronous image generation",
  baseUrl: "https://api.seedance.nz/v1",
  protocol: "openai-image" as const,
  capabilities: ["image"] as const,
} as const;

export const ZHENZHEN_CONNECTIONS = [
  ZHENZHEN_BUILTIN_PROVIDER,
  {
    ...ZHENZHEN_BUILTIN_PROVIDER,
    connectionId: "z-chat",
    protocol: "chat-completions",
    capabilities: ["chat"],
  },
  {
    ...ZHENZHEN_BUILTIN_PROVIDER,
    connectionId: "z-video",
    protocol: "openai-video",
    capabilities: ["video"],
  },
] as const;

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
  ZHENZHEN_BUILTIN_PROVIDER,
] as const;

export const DEEPSEEK_BUILTIN_KEY = "builtin:deepseek";
export const ZHENZHEN_BUILTIN_KEY = "builtin:zhenzhen";

export function customProviderKey(providerId: string) {
  return `custom:${providerId}`;
}

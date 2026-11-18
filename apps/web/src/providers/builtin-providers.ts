import {
  ZHENZHEN_CONFIG,
  ZHENZHEN_CONNECTIONS,
} from "@loomic/addon-zhenzhen/config";
import { providerAddons } from "./addons";
export { ZHENZHEN_CONNECTIONS };
export const ZHENZHEN_BUILTIN_PROVIDER = {
  ...ZHENZHEN_CONFIG,
  key: "builtin:zhenzhen",
  displayName: "ZHENZHEN",
  description: "ZHENZHEN chat, image and video generation",
} as const;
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
export const ZHENZHEN_BUILTIN_KEY = "builtin:zhenzhen";

export function customProviderKey(providerId: string) {
  return `custom:${providerId}`;
}

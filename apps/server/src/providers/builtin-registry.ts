import {
  DEEPSEEK_CONFIG,
  isDeepSeekConnection,
} from "./deepseek/deepseek-config.js";
import {
  ZHENZHEN_CONFIG,
  isZhenzhenConnection,
} from "./zhenzhen/zhenzhen-config.js";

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
  {
    providerId: ZHENZHEN_CONFIG.providerId,
    displayName: "ZHENZHEN",
    description: "ZHENZHEN chat, asynchronous image and video generation",
  },
];

export function isBuiltinConnection(connection: {
  providerId: string;
  connectionId: string;
}) {
  return isDeepSeekConnection(connection) || isZhenzhenConnection(connection);
}

export function getBuiltinProviders() {
  return BUILTIN_PROVIDERS.map((provider) => ({ ...provider }));
}

export function isBuiltinProvider(providerId: string) {
  return BUILTIN_PROVIDERS.some(
    (provider) => provider.providerId === providerId,
  );
}

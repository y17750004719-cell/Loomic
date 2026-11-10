export const ZHENZHEN_CONFIG = {
  providerId: "ZHENZHEN",
  // Keep the existing route and API-key environment variable stable.
  connectionId: "z-image",
  baseUrl: "https://api.seedance.nz/v1",
  protocol: "openai-image" as const,
  capabilities: ["image"] as const,
};

export const ZHENZHEN_CHAT_CONFIG = {
  ...ZHENZHEN_CONFIG,
  connectionId: "z-chat",
  protocol: "chat-completions" as const,
  capabilities: ["chat"] as const,
};

export const ZHENZHEN_VIDEO_CONFIG = {
  ...ZHENZHEN_CONFIG,
  connectionId: "z-video",
  protocol: "openai-video" as const,
  capabilities: ["video"] as const,
};

export const ZHENZHEN_CONNECTIONS = [
  ZHENZHEN_CONFIG,
  ZHENZHEN_CHAT_CONFIG,
  ZHENZHEN_VIDEO_CONFIG,
] as const;

export function getZhenzhenConnectionConfig(connectionId: string) {
  return ZHENZHEN_CONNECTIONS.find(
    (config) => config.connectionId === connectionId,
  );
}

export function isZhenzhenConnection(connection: {
  providerId: string;
  connectionId: string;
}) {
  return (
    connection.providerId === ZHENZHEN_CONFIG.providerId &&
    getZhenzhenConnectionConfig(connection.connectionId) !== undefined
  );
}

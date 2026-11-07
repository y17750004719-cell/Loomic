export const DEEPSEEK_CONFIG = {
  providerId: "deepseek",
  connectionId: "deepseek-official",
  baseUrl: "https://api.deepseek.com",
  protocol: "responses" as const,
  capabilities: ["chat"] as const,
};

export const DEEPSEEK_DEFAULT_MODELS = [
  "deepseek-flash",
  "deepseek-v4-pro",
] as const;

export function isDeepSeekConnection(connection: {
  providerId: string;
  connectionId: string;
}) {
  return (
    connection.providerId === DEEPSEEK_CONFIG.providerId &&
    connection.connectionId === DEEPSEEK_CONFIG.connectionId
  );
}

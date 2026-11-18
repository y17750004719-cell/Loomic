/** Build-time contracts only. Provider capability schemas belong to each add-on. */
export interface AddonManifest {
  id: string;
  displayName: string;
  version: string;
  apiVersion: 1;
  extensions: readonly ("provider" | "node")[];
}
export interface AddonConnection {
  providerId: string;
  connectionId: string;
  protocol:
    | "responses"
    | "chat-completions"
    | "openai-image"
    | "openai-video"
    | "gemini";
  baseUrl: string;
  capabilities: readonly ("chat" | "image" | "video")[];
  models: readonly string[];
  enabled: boolean;
  apiKey?: string;
}
export interface ProviderPlugin {
  manifest: AddonManifest;
  connections: readonly Omit<
    AddonConnection,
    "models" | "enabled" | "apiKey"
  >[];
  ownsConnection(
    connection: Pick<AddonConnection, "providerId" | "connectionId">,
  ): boolean;
  classifyModel(model: string): "chat" | "image" | "video";
}
/** Node extensions are a separate contract; a provider never registers canvas components. */
export interface NodePlugin<TComponent> {
  manifest: AddonManifest;
  type: string;
  component: TComponent;
}
export function defineProviderPlugin<T extends ProviderPlugin>(plugin: T): T {
  if (
    plugin.manifest.apiVersion !== 1 ||
    !plugin.manifest.extensions.includes("provider")
  )
    throw new Error("Unsupported provider add-on API version or extension.");
  if (!/^[a-z][a-z0-9-]*$/.test(plugin.manifest.id))
    throw new Error("Invalid add-on ID.");
  if (
    new Set(plugin.connections.map((connection) => connection.connectionId))
      .size !== plugin.connections.length
  )
    throw new Error("Duplicate add-on connection ID.");
  return plugin;
}
export function defineProviderPlugins<T extends ProviderPlugin>(
  plugins: T[],
): T[] {
  const ids = new Set<string>();
  const routes = new Set<string>();
  for (const plugin of plugins) {
    defineProviderPlugin(plugin);
    if (ids.has(plugin.manifest.id))
      throw new Error(`Duplicate add-on ID: ${plugin.manifest.id}`);
    ids.add(plugin.manifest.id);
    for (const connection of plugin.connections) {
      const route = connection.connectionId;
      if (routes.has(route))
        throw new Error(`Duplicate add-on connection: ${route}`);
      routes.add(route);
    }
  }
  return plugins;
}

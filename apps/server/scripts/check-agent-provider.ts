import {
  hasGoogleAgentCredentials,
  loadServerEnv,
  resolveAgentModelSpecifier,
  resolveChatConnection,
} from "../src/config/env.js";
import { createRuntimeProviderConfigStore } from "../src/config/runtime-provider-config.js";

function configured(value: string | undefined) {
  return Boolean(
    value?.trim() &&
      !/^(?:your-|your_|<|>)|your_project|your-project|replace-me/i.test(value),
  );
}

try {
  const initial = loadServerEnv();
  const stored = await createRuntimeProviderConfigStore(
    initial.dataRoot,
  ).inspectActiveConnections(initial.providerConnections);
  const env = loadServerEnv({ providerConnections: stored });
  const specifier = resolveAgentModelSpecifier(env);
  const colon = specifier.indexOf(":");
  const route = specifier.slice(0, colon);
  const model = specifier.slice(colon + 1);
  const hasCredentials =
    route === "google"
      ? hasGoogleAgentCredentials({
          ...(configured(env.googleApiKey)
            ? { googleApiKey: env.googleApiKey }
            : {}),
          ...(configured(env.googleVertexProject)
            ? { googleVertexProject: env.googleVertexProject }
            : {}),
          ...(configured(env.googleVertexLocation)
            ? { googleVertexLocation: env.googleVertexLocation }
            : {}),
        })
      : configured(
          resolveChatConnection(route, model, env.providerConnections)?.apiKey,
        );
  if (!hasCredentials) throw new Error("Chat model unavailable");
} catch {
  // Parser errors can contain raw configuration. Only emit a fixed diagnostic.
  console.error(
    "错误：当前聊天模型路由不可用，请配置已启用的聊天模型及对应凭据。",
  );
  process.exitCode = 1;
}

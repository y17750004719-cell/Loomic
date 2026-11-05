import { bootstrap } from "global-agent";
import { closeSqlite } from "./database/sqlite-connection.js";
import { MediaPersistenceService } from "./features/uploads/media-persistence-service.js";

// Enable HTTP proxy for all outbound requests if http_proxy / https_proxy is set
bootstrap();

// Native fetch() proxy — needed for @google/generative-ai SDK
if (process.env.GLOBAL_AGENT_HTTP_PROXY) {
  const { ProxyAgent, setGlobalDispatcher } = await import("undici");
  setGlobalDispatcher(new ProxyAgent(process.env.GLOBAL_AGENT_HTTP_PROXY));
}

import { buildApp } from "./app.js";
import { loadServerEnv } from "./config/env.js";
import { createRuntimeProviderConfigStore } from "./config/runtime-provider-config.js";
import { createLocalRequestAuthenticator } from "./database/user.js";
import { createAgentRunMetadataService } from "./features/agent-runs/agent-run-service.js";
import { createViewerService } from "./features/bootstrap/ensure-user-foundation.js";
import { startCleanupJobs } from "./features/cleanup/scheduled-cleanup.js";
import { createLocalClient } from "./local-client.js";
import { structuredLogger } from "./utils/structured-logger.js";

const initialEnv = loadServerEnv();
const providerSettingsStore = createRuntimeProviderConfigStore(
  initialEnv.dataRoot,
);
await providerSettingsStore.initialize(initialEnv.providerConnections);
const env = loadServerEnv({
  providerConnections: providerSettingsStore.getActiveConnections(),
});
const adminClient = createLocalClient(env);
const agentRunMetadataService = createAgentRunMetadataService({
  getAdminClient: () => adminClient,
});
const app = buildApp({
  agentRunMetadataService,
  env,
  providerSettingsStore,
});

const host = process.env.HOST ?? "127.0.0.1";

try {
  const user = await createLocalRequestAuthenticator().authenticate({
    headers: {},
  });
  if (!user) throw new Error("Local user unavailable");
  await createViewerService({
    getAdminClient: () => createLocalClient(env),
    skillsRoot: env.skillsRoot,
  }).ensureViewer(user);

  await new MediaPersistenceService(
    `http://localhost:${env.port}`,
  ).synchronizeAll(adminClient.database);

  if (env.authMode === "local") {
    const recovered = await agentRunMetadataService.recoverInterruptedRuns();
    if (recovered > 0)
      structuredLogger.warn("agent_runs_interrupted_after_restart", {
        recovered,
      });
  }

  const stopCleanup = startCleanupJobs(adminClient);
  app.addHook("onClose", stopCleanup);
  app.addHook("onClose", async () => closeSqlite(env.dataRoot));
  const shutdown = async () => {
    await app.close();
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  await app.listen({
    host,
    port: env.port,
  });

  structuredLogger.info("server_listening", {
    host,
    port: env.port,
  });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}

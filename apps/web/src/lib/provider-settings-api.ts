import type { AddonManifest } from "@loomic/addon-sdk";
import type { ModelContext, ModelRules } from "@loomic/shared";
import { getServerBaseUrl } from "./env";

export type ProviderSettingsConnection = {
  /** Retained for reading older responses; never used as a provider label. */
  displayName?: string;
  modelRules?: ModelRules;
  modelContexts?: Record<string, ModelContext>;
  providerId: string;
  connectionId: string;
  protocol: string;
  baseUrl: string;
  /** API capabilities; model categories are inferred separately. */
  capabilities: Array<"chat" | "image" | "video" | "workflow">;
  models: string[];
  enabled: boolean;
  webToolsEnabled?: boolean;
  hasKey: boolean;
  keyPreview: string;
  isBuiltin?: boolean;
};

export type ProviderSettingsResponse = {
  providers: ProviderSettingsConnection[];
  builtinProviderIds: string[];
};

export type AddonSettings = AddonManifest & { enabled: boolean };

export function fetchAddonSettings(accessToken: string) {
  return requestProviderSettings<{ addons: AddonSettings[] }>(
    accessToken,
    undefined,
    "/api/addons",
  );
}

export function updateAddonSettings(
  accessToken: string,
  id: string,
  enabled: boolean,
) {
  return requestProviderSettings<{ addons: AddonSettings[] }>(
    accessToken,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    },
    `/api/addons/${encodeURIComponent(id)}`,
  );
}

export type ProviderSettingsPatch = {
  displayName?: string;
  modelRules?: ModelRules;
  modelContexts?: Record<string, ModelContext>;
  connectionId: string;
  baseUrl: string;
  providerId?: string;
  protocol?: ProviderSettingsConnection["protocol"];
  capabilities?: ProviderSettingsConnection["capabilities"];
  models?: string[];
  enabled?: boolean;
  webToolsEnabled?: boolean;
  apiKey?: string;
  clearApiKey?: boolean;
};

type NewProviderConnection = Omit<
  ProviderSettingsPatch,
  "clearApiKey" | "providerId"
> &
  Required<Pick<ProviderSettingsPatch, "protocol" | "providerId">> & {
    newProvider?: boolean;
  };

export type FetchModelsResponse = {
  metadata?: Array<{
    id: string;
    connectionId: string;
    displayName?: string;
    inputTokenLimit?: number;
    outputTokenLimit?: number;
    supportedGenerationMethods?: string[];
    thinking?: boolean;
  }>;
  total: number;
  models: Record<"chat" | "image" | "video", string[]>;
  raw: string[];
  failures: Array<{ connectionId: string; message: string }>;
};

export type TemporaryConnectionParams = {
  providerId?: string;
  protocol: ProviderSettingsConnection["protocol"];
  baseUrl: string;
  apiKey: string;
};

async function requestProviderSettings<T = ProviderSettingsResponse>(
  accessToken: string,
  init?: RequestInit,
  path = "/api/provider-settings",
): Promise<T> {
  const response = await fetch(`${getServerBaseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      body?.message ??
        body?.error?.message ??
        (init?.method === "PUT" ||
        init?.method === "PATCH" ||
        (init?.method === "POST" &&
          path === "/api/provider-settings/connections")
          ? "Failed to save provider settings."
          : "Failed to load provider settings."),
    );
  }
  return (await response.json()) as T;
}

export function fetchAvailableModels(
  accessToken: string,
  options?: { connectionId?: string },
) {
  const query =
    options?.connectionId !== undefined
      ? `?connectionId=${encodeURIComponent(options.connectionId)}`
      : "";
  return requestProviderSettings<FetchModelsResponse>(
    accessToken,
    undefined,
    `/api/provider-settings/models${query}`,
  );
}

export function fetchModelsFromTemporaryConnection(
  accessToken: string,
  params: TemporaryConnectionParams,
) {
  return requestProviderSettings<FetchModelsResponse>(
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    },
    "/api/provider-settings/models/preview",
  );
}

export function updateProviderConnection(
  accessToken: string,
  connectionId: string,
  updates: {
    models: string[];
    modelRules?: ModelRules;
    modelContexts?: Record<string, ModelContext>;
  },
) {
  return requestProviderSettings(
    accessToken,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    },
    `/api/provider-settings/connections/${encodeURIComponent(connectionId)}`,
  );
}

export function fetchProviderSettings(accessToken: string) {
  return requestProviderSettings(accessToken);
}

export function createProviderConnection(
  accessToken: string,
  connection: NewProviderConnection,
) {
  return requestProviderSettings<
    ProviderSettingsResponse & { connection: ProviderSettingsConnection }
  >(
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(connection),
    },
    "/api/provider-settings/connections",
  );
}

export function updateProviderSettings(
  accessToken: string,
  providers: ProviderSettingsPatch[],
) {
  return requestProviderSettings(accessToken, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ providers }),
  });
}

export function deleteProviderConnection(
  accessToken: string,
  connectionId: string,
) {
  return requestProviderSettings(
    accessToken,
    {
      method: "DELETE",
    },
    `/api/provider-settings/${encodeURIComponent(connectionId)}`,
  );
}

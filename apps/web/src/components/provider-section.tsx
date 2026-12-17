"use client";

import { parseModelListText } from "@/components/providers/parse-model-list";

import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { ProviderLogo } from "@/components/ui/motif/provider-logo";
import { useAuth } from "@/lib/auth-context";
import {
  type ProviderSettingsConnection,
  createProviderConnection,
  deleteProviderConnection,
  fetchProviderSettings,
  updateGlobalProxy,
  updateProviderSettings,
} from "@/lib/provider-settings-api";
import { providerAddons } from "@/providers/addons";
import {
  BUILTIN_PROVIDERS,
  DEEPSEEK_BUILTIN_KEY,
  customProviderKey,
} from "@/providers/builtin-providers";
import { DeepSeekSettingsForm } from "@/providers/deepseek/deepseek-settings-form";
import {
  ConnectionForm,
  type ProviderFormData,
} from "./providers/connection-form";
import {
  GlobalProxyCard,
  ProviderProxyFields,
} from "./providers/provider-proxy-fields";

type Protocol = ProviderSettingsConnection["protocol"];
type ViewMode = "list" | "edit" | "create";

const emptyForm: ProviderFormData = {
  connectionId: "",
  providerId: "",
  newProvider: true,
  protocol: "responses",
  baseUrl: "https://api.example.com/v1",
  apiKey: "",
  clearApiKey: false,
  capabilities: ["chat"],
  models: "",
  enabled: true,
};

export function ProviderSection() {
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const { session } = useAuth();
  const token = session?.access_token;
  const [connections, setConnections] = useState<ProviderSettingsConnection[]>(
    [],
  );
  const [builtinProviderIds, setBuiltinProviderIds] = useState<string[]>([]);
  const [globalProxy, setGlobalProxy] = useState<{
    managed?: boolean | undefined;
    enabled: boolean;
    url?: string | undefined;
    hasAuth?: boolean | undefined;
    envProxyLabel?: string | undefined;
  }>({ enabled: false });
  const [selectedProviderId, setSelectedProviderId] =
    useState<string>(DEEPSEEK_BUILTIN_KEY);
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [editingConnectionId, setEditingConnectionId] = useState<string | null>(
    null,
  );
  const [formData, setFormData] = useState<ProviderFormData>(emptyForm);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const savingConnection = useRef(false);
  const deletingConnection = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const { builtinSummaries, customSummaries } = useMemo(() => {
    const builtins = BUILTIN_PROVIDERS.filter((definition) =>
      builtinProviderIds.includes(definition.providerId),
    ).map((definition) => {
      const items = connections.filter(
        (item) => item.isBuiltin && item.providerId === definition.providerId,
      );
      return {
        key: definition.key,
        providerId: definition.providerId,
        displayName: definition.displayName,
        connectionCount: items.length,
        hasAllKeys: items.some((connection) => connection.hasKey),
        enabled: items.some((connection) => connection.enabled),
        configured: items.length > 0,
      };
    });
    const grouped = new Map<string, ProviderSettingsConnection[]>();
    for (const connection of connections) {
      if (connection.isBuiltin) continue;
      const group = grouped.get(connection.providerId) ?? [];
      group.push(connection);
      grouped.set(connection.providerId, group);
    }
    const custom = [...grouped.entries()]
      .map(([providerId, items]) => ({
        key: customProviderKey(providerId),
        providerId,
        displayName: providerId,
        connectionCount: items.length,
        hasAllKeys: items.every((item) => item.hasKey),
      }))
      .sort((a, b) => a.providerId.localeCompare(b.providerId));
    return { builtinSummaries: builtins, customSummaries: custom };
  }, [connections, builtinProviderIds]);

  const selectedAddon = providerAddons.find(
    (addon) =>
      addon.builtin.key === selectedProviderId &&
      builtinProviderIds.includes(addon.builtin.providerId),
  );
  const selectedConnections = useMemo(() => {
    const builtin = BUILTIN_PROVIDERS.find(
      (provider) => provider.key === selectedProviderId,
    );
    if (builtin) {
      return connections.filter(
        (connection) =>
          connection.isBuiltin && connection.providerId === builtin.providerId,
      );
    }
    const providerId = selectedProviderId.replace(/^custom:/, "");
    return connections
      .filter(
        (connection) =>
          !connection.isBuiltin && connection.providerId === providerId,
      )
      .sort((a, b) => a.connectionId.localeCompare(b.connectionId));
  }, [connections, selectedProviderId]);

  useEffect(() => {
    if (!token) return;
    let current = true;
    fetchProviderSettings(token)
      .then(({ providers, builtinProviderIds, globalProxy, envProxyLabel }) => {
        if (!current) return;
        setConnections(providers);
        setBuiltinProviderIds(builtinProviderIds);
        setGlobalProxy({
          ...(globalProxy ?? { enabled: false }),
          envProxyLabel,
        });
        const first = providers[0];
        setSelectedProviderId(
          first?.isBuiltin
            ? (BUILTIN_PROVIDERS.find(
                (provider) => provider.providerId === first.providerId,
              )?.key ?? DEEPSEEK_BUILTIN_KEY)
            : first
              ? customProviderKey(first.providerId)
              : DEEPSEEK_BUILTIN_KEY,
        );
        setError(null);
      })
      .catch((loadError) => {
        if (current)
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Failed to load provider settings.",
          );
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [token]);

  function selectProvider(providerId: string) {
    setSelectedProviderId(providerId);
    setViewMode("list");
    setEditingConnectionId(null);
    setError(null);
    setSaved(false);
  }

  function startCreate(providerId?: string) {
    const first = connections.find(
      (connection) => connection.providerId === providerId,
    );
    setFormData({
      ...emptyForm,
      providerId: providerId ?? "",
      newProvider: providerId === undefined,
      connectionId: `conn-${crypto.randomUUID()}`,
      baseUrl: first?.baseUrl ?? emptyForm.baseUrl,
      capabilities: first?.capabilities ?? emptyForm.capabilities,
    });
    setEditingConnectionId(null);
    setViewMode("create");
    setError(null);
    setSaved(false);
  }

  function startEdit(connection: ProviderSettingsConnection) {
    setFormData({
      connectionId: connection.connectionId,
      providerId: connection.providerId,
      newProvider: false,
      protocol: connection.protocol,
      midjourneyConfig: connection.midjourneyConfig,
      proxy: connection.proxy,
      baseUrl: connection.baseUrl,
      apiKey: "",
      clearApiKey: false,
      capabilities: connection.capabilities,
      models: connection.models.join(", "),
      modelRules: connection.modelRules ?? {},
      modelContexts: connection.modelContexts ?? {},
      enabled: connection.enabled,
    });
    setEditingConnectionId(connection.connectionId);
    setViewMode("edit");
    setError(null);
    setSaved(false);
  }

  async function saveForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !formData.connectionId || savingConnection.current) return;
    if (viewMode === "create" && !formData.providerId.trim()) return;
    savingConnection.current = true;
    setSaving(true);
    setError(null);
    setSaved(false);
    const models = parseModelListText(formData.models);
    const patch = {
      connectionId: formData.connectionId,
      baseUrl: formData.baseUrl.trim(),
      protocol: formData.protocol,
      ...(formData.proxy ? { proxy: formData.proxy } : {}),
      ...(formData.protocol === "midjourney-proxy"
        ? {
            midjourneyConfig: formData.midjourneyConfig ?? {
              authMode: "bearer" as const,
              defaultSpeedMode: "default" as const,
            },
          }
        : {}),
      capabilities: formData.capabilities,
      models,
      modelRules: formData.modelRules ?? {},
      ...(formData.modelContexts
        ? { modelContexts: formData.modelContexts }
        : {}),
      enabled: formData.enabled,
      ...(formData.apiKey.trim() ? { apiKey: formData.apiKey.trim() } : {}),
    };
    try {
      const result =
        viewMode === "edit"
          ? await updateProviderSettings(token, [
              {
                ...patch,
                ...(formData.clearApiKey ? { clearApiKey: true } : {}),
              },
            ])
          : await createProviderConnection(token, {
              ...patch,
              providerId: formData.providerId.trim(),
              newProvider: formData.newProvider,
            });
      setConnections(result.providers);
      const savedConnection = result.providers.find(
        (item) => item.connectionId === patch.connectionId,
      );
      if (savedConnection)
        setSelectedProviderId(customProviderKey(savedConnection.providerId));
      setViewMode("list");
      setEditingConnectionId(null);
      setSaved(true);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Failed to save provider settings.",
      );
    } finally {
      savingConnection.current = false;
      setSaving(false);
    }
  }

  async function removeConnection(connectionId: string) {
    if (!token || deletingConnection.current) return;
    deletingConnection.current = true;
    try {
      if (
        !(await confirm({
          title: "删除供应商连接",
          description: `确定删除「${connectionId}」吗？删除后该连接的本地配置将被移除。`,
          confirmLabel: "删除",
          destructive: true,
        }))
      )
        return;
      setDeleting(true);
      setError(null);
      const result = await deleteProviderConnection(token, connectionId);
      setConnections(result.providers);
      const stillSelected = result.providers.some(
        (item) =>
          !item.isBuiltin &&
          customProviderKey(item.providerId) === selectedProviderId,
      );
      if (!stillSelected) {
        const nextProvider = result.providers.find((item) => !item.isBuiltin);
        setSelectedProviderId(
          nextProvider
            ? customProviderKey(nextProvider.providerId)
            : DEEPSEEK_BUILTIN_KEY,
        );
      }
      setViewMode("list");
      setSaved(true);
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Failed to delete provider connection.",
      );
    } finally {
      deletingConnection.current = false;
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 md:flex-row">
      {confirmDialog}
      <aside className="w-full shrink-0 md:w-56">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Providers</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Add provider"
            onClick={() => startCreate()}
          >
            <Plus aria-hidden="true" />
          </Button>
        </div>
        <div className="mb-4">
          <h3 className="mb-2 text-xs uppercase tracking-[0.16em] text-muted-foreground">
            Built-in
          </h3>
          <div className="space-y-1">
            {builtinSummaries.map((summary) => (
              <ProviderSidebarButton
                key={summary.key}
                summary={summary}
                selected={selectedProviderId === summary.key}
                onClick={() => selectProvider(summary.key)}
              />
            ))}
          </div>
        </div>
        {customSummaries.length > 0 && (
          <div>
            <h3 className="mb-2 text-xs uppercase tracking-[0.16em] text-muted-foreground">
              Custom
            </h3>
            <div className="space-y-1">
              {customSummaries.map((summary) => (
                <ProviderSidebarButton
                  key={summary.key}
                  summary={summary}
                  selected={selectedProviderId === summary.key}
                  onClick={() => selectProvider(summary.key)}
                />
              ))}
            </div>
          </div>
        )}
        {customSummaries.length === 0 && (
          <p className="text-xs text-muted-foreground">No custom providers.</p>
        )}
      </aside>

      <main className="min-w-0 flex-1">
        <GlobalProxyCard
          value={globalProxy}
          onSave={async (value) => {
            if (!token) throw new Error("请先登录。");
            const result = await updateGlobalProxy(token, value);
            setGlobalProxy(result.globalProxy);
          }}
        />
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading providers...</p>
        ) : null}
        {error && (
          <p role="alert" className="mb-3 text-sm text-destructive">
            {error}
          </p>
        )}
        {saved && viewMode === "list" && (
          <output className="mb-3 text-sm text-emerald-700 dark:text-emerald-400">
            Provider settings saved.
          </output>
        )}
        {!loading &&
        viewMode === "list" &&
        selectedProviderId === DEEPSEEK_BUILTIN_KEY ? (
          <DeepSeekSettingsForm
            key={selectedConnections[0]?.connectionId ?? "deepseek-new"}
            connection={selectedConnections[0]}
            token={token}
            ProxyFields={ProviderProxyFields}
            onSave={async (values) => {
              if (!token) throw new Error("Sign in to save provider settings.");
              const result = await updateProviderSettings(token, [
                {
                  providerId: "deepseek",
                  connectionId: "deepseek-official",
                  protocol: values.protocol,
                  baseUrl: "https://api.deepseek.com",
                  capabilities: ["chat"],
                  models: values.models,
                  enabled: values.enabled,
                  ...(values.proxy &&
                  (values.proxy.mode !== "inherit" ||
                    selectedConnections[0]?.proxy)
                    ? { proxy: values.proxy }
                    : {}),
                  webToolsEnabled: values.webToolsEnabled,
                  ...(values.apiKey ? { apiKey: values.apiKey } : {}),
                  ...(values.clearApiKey ? { clearApiKey: true } : {}),
                },
              ]);
              setConnections(result.providers);
              setSaved(true);
              setError(null);
            }}
          />
        ) : !loading && viewMode === "list" && selectedAddon ? (
          <selectedAddon.SettingsForm
            key={selectedAddon.manifest.id}
            connections={selectedConnections}
            token={token}
            onSave={async (values) => {
              if (!token) throw new Error("Sign in to save provider settings.");
              const result = await updateProviderSettings(token, values);
              setConnections(result.providers);
              setSaved(true);
              setError(null);
            }}
          />
        ) : !loading && viewMode === "list" && selectedProviderId ? (
          <ConnectionList
            connections={selectedConnections}
            onAdd={() =>
              startCreate(selectedProviderId.replace(/^custom:/, ""))
            }
            onEdit={startEdit}
            onDelete={removeConnection}
            deleting={deleting}
          />
        ) : !loading && viewMode === "list" ? (
          <EmptyPanel onAdd={() => startCreate()} />
        ) : !loading ? (
          <ConnectionForm
            key={formData.connectionId}
            mode={viewMode === "create" ? "create" : "edit"}
            token={token}
            data={formData}
            existingProviderIds={[
              ...customSummaries.map((summary) => summary.providerId),
            ]}
            reservedProviderIds={builtinProviderIds}
            editingConnectionId={editingConnectionId}
            keyPreview={
              connections.find(
                (connection) => connection.connectionId === editingConnectionId,
              )?.keyPreview ?? ""
            }
            saving={saving}
            error={error}
            saved={saved}
            onChange={setFormData}
            onModelsSaved={setConnections}
            onSubmit={saveForm}
            onCancel={() => {
              setViewMode("list");
              setError(null);
            }}
          />
        ) : null}
      </main>
    </div>
  );
}

function ConnectionList({
  connections,
  onAdd,
  onEdit,
  onDelete,
  deleting,
}: {
  connections: ProviderSettingsConnection[];
  onAdd: () => void;
  onEdit: (connection: ProviderSettingsConnection) => void;
  onDelete: (connectionId: string) => void;
  deleting: boolean;
}) {
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Connections</h2>
        <Button type="button" size="sm" onClick={onAdd}>
          <Plus aria-hidden="true" />
          Add connection
        </Button>
      </div>
      <div className="space-y-3">
        {connections.map((connection) => (
          <article
            key={connection.connectionId}
            className="rounded-xl border border-border bg-card p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate font-medium">
                  {connection.connectionId}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {protocolLabel(connection.protocol)} · {connection.protocol}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs ${connection.hasKey ? "text-emerald-600 dark:text-success" : "text-muted-foreground"}`}
              >
                {connection.hasKey ? (
                  <Check aria-hidden="true" className="h-3.5 w-3.5" />
                ) : null}
                {connection.hasKey ? connection.keyPreview : "No API key"}
              </span>
            </div>
            <dl className="mt-3 space-y-1 text-xs">
              <div className="flex gap-3">
                <dt className="w-20 shrink-0 text-muted-foreground">
                  Base URL
                </dt>
                <dd className="min-w-0 truncate font-mono">
                  {connection.baseUrl}
                </dd>
              </div>
              <div className="flex gap-3">
                <dt className="w-20 shrink-0 text-muted-foreground">Models</dt>
                <dd className="min-w-0 truncate">
                  {connection.models.join(", ") || "No models configured"}
                </dd>
              </div>
            </dl>
            <div className="mt-4 flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Edit ${connection.connectionId}`}
                onClick={() => onEdit(connection)}
              >
                <Pencil aria-hidden="true" />
                Edit
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={deleting}
                onClick={() => onDelete(connection.connectionId)}
              >
                <Trash2 aria-hidden="true" />
                Delete
              </Button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function ProviderSidebarButton({
  summary,
  selected,
  onClick,
}: {
  summary: {
    key: string;
    providerId: string;
    displayName: string;
    connectionCount: number;
    hasAllKeys: boolean;
    enabled?: boolean;
    configured?: boolean;
  };
  selected: boolean;
  onClick: () => void;
}) {
  const builtin = summary.configured !== undefined;
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`flex min-h-14 w-full items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${selected ? "border-primary/40 bg-accent text-foreground" : "border-transparent text-muted-foreground hover:border-border hover:bg-muted hover:text-foreground"}`}
    >
      <ProviderLogo provider={summary.providerId} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">
          {summary.displayName}
        </span>
        {builtin ? (
          <span className="block text-xs">
            {!summary.configured || !summary.hasAllKeys
              ? "Not configured"
              : summary.enabled
                ? "Active"
                : "Inactive"}
          </span>
        ) : (
          <>
            <span className="block text-xs">
              {summary.connectionCount} connection
              {summary.connectionCount === 1 ? "" : "s"}
            </span>
          </>
        )}
      </span>
      {summary.hasAllKeys && (
        <Check
          aria-label={
            builtin ? "API key configured" : "All API keys configured"
          }
          className="ml-2 h-4 w-4 shrink-0 text-emerald-600 dark:text-success"
        />
      )}
    </button>
  );
}

function EmptyPanel({ onAdd }: { onAdd: () => void }) {
  return (
    <div className="flex min-h-56 flex-col items-center justify-center rounded-xl border border-dashed border-border p-8 text-center">
      <p className="font-medium">No provider selected</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Create your first connection to start routing model requests.
      </p>
      <Button type="button" className="mt-4" size="sm" onClick={onAdd}>
        <Plus aria-hidden="true" />
        Add provider
      </Button>
    </div>
  );
}

function protocolLabel(protocol: Protocol | undefined) {
  if (protocol === "responses") return "Chat responses";
  if (protocol === "chat-completions") return "Chat Completions";
  if (protocol === "openai-image") return "OpenAI image";
  if (protocol === "openai-video") return "OpenAI video";
  if (protocol === "gemini") return "Gemini";
  return "Connection";
}

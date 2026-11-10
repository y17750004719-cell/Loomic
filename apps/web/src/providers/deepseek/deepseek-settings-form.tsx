"use client";

import { Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";

import { ModelPicker } from "@/components/model-picker";
import { ModelsList } from "@/components/models-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  type FetchModelsResponse,
  type ProviderSettingsConnection,
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
} from "@/lib/provider-settings-api";
import { DEEPSEEK_BUILTIN_KEY } from "../builtin-providers";
import { DeepSeekWebToolsSettings } from "./deepseek-web-tools-settings";

const API_BASE_URL = "https://api.deepseek.com";
const MODELS_ENDPOINT = `${API_BASE_URL}/models`;
const DEFAULT_MODELS = ["deepseek-flash", "deepseek-v4-pro"];
type ChatProtocol = "responses" | "chat-completions";

export function DeepSeekSettingsForm({
  connection,
  token,
  onSave,
}: {
  connection: ProviderSettingsConnection | undefined;
  token: string | undefined;
  onSave: (values: {
    apiKey?: string;
    clearApiKey?: boolean;
    protocol: ChatProtocol;
    models: string[];
    enabled: boolean;
    webToolsEnabled: boolean;
  }) => Promise<void>;
}) {
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [protocol, setProtocol] = useState<ChatProtocol>(
    connection?.protocol === "chat-completions"
      ? "chat-completions"
      : "responses",
  );
  const [modelText, setModelText] = useState(
    (connection?.models ?? DEFAULT_MODELS).join(", "),
  );
  const models = [
    ...new Set(
      modelText
        .split(",")
        .map((model) => model.trim())
        .filter(Boolean),
    ),
  ];
  const [enabled, setEnabled] = useState(connection?.enabled ?? true);
  const [webToolsEnabled, setWebToolsEnabled] = useState(
    connection?.webToolsEnabled ?? false,
  );
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] =
    useState<FetchModelsResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasWebToolsKey = Boolean(
    apiKey.trim() || (connection?.hasKey && !clearApiKey),
  );

  async function fetchModels() {
    if (!token) return;
    setFetchingModels(true);
    setError(null);
    try {
      const result = apiKey.trim()
        ? await fetchModelsFromTemporaryConnection(token, {
            providerId: "deepseek",
            protocol,
            baseUrl: API_BASE_URL,
            apiKey: apiKey.trim(),
          })
        : connection?.hasKey
          ? await fetchAvailableModels(token, {
              connectionId: "deepseek-official",
            })
          : null;
      if (!result) {
        setError("Enter an API key to fetch models.");
      } else if (result.total === 0) {
        setError(result.failures[0]?.message ?? "No models found.");
      } else {
        setFetchedModels(result);
      }
    } catch (fetchError) {
      setError(
        fetchError instanceof Error
          ? fetchError.message
          : "Failed to fetch DeepSeek models.",
      );
    } finally {
      setFetchingModels(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (enabled && (!connection?.hasKey || clearApiKey) && !apiKey.trim()) {
      setError("Enter an API key before enabling DeepSeek.");
      return;
    }
    if (enabled && models.length === 0) {
      setError("Select at least one model before enabling DeepSeek.");
      return;
    }
    if (webToolsEnabled && !hasWebToolsKey) {
      setError("Add a DeepSeek API key before enabling web tools.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(clearApiKey && !apiKey.trim() ? { clearApiKey: true } : {}),
        protocol,
        models,
        enabled: clearApiKey && !apiKey.trim() ? false : enabled,
        webToolsEnabled,
      });
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Failed to save DeepSeek settings.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-5">
      <header>
        <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
          Official provider
        </p>
        <h2 className="text-lg font-semibold">DeepSeek</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          API base URL: {API_BASE_URL}
        </p>
        <dl className="mt-3 grid gap-3 border-y py-3 text-sm sm:grid-cols-2">
          <div className="space-y-1">
            <dt>
              <label
                htmlFor="deepseek-chat-protocol"
                className="text-xs text-muted-foreground"
              >
                Chat protocol
              </label>
            </dt>
            <dd>
              <select
                id="deepseek-chat-protocol"
                value={protocol}
                onChange={(event) =>
                  setProtocol(event.target.value as ChatProtocol)
                }
                className="flex h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <option value="responses">Responses</option>
                <option value="chat-completions">Chat Completions</option>
              </select>
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Chat endpoint</dt>
            <dd className="break-all font-mono text-xs">
              POST {API_BASE_URL}/
              {protocol === "responses" ? "responses" : "chat/completions"}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Model discovery</dt>
            <dd className="break-all font-mono text-xs">
              GET {MODELS_ENDPOINT}
            </dd>
          </div>
        </dl>
      </header>

      <div className="space-y-2">
        <label htmlFor="deepseek-api-key" className="text-sm font-medium">
          API key
        </label>
        <div className="flex gap-2">
          <Input
            id="deepseek-api-key"
            type="password"
            autoComplete="new-password"
            value={apiKey}
            placeholder={connection?.hasKey ? connection.keyPreview : "sk-..."}
            onChange={(event) => {
              setApiKey(event.target.value);
              if (event.target.value) setClearApiKey(false);
            }}
          />
          {connection?.hasKey && (
            <Button
              type="button"
              variant={clearApiKey ? "secondary" : "ghost"}
              size="icon-sm"
              aria-label={
                clearApiKey ? "Keep saved API key" : "Clear saved API key"
              }
              title={clearApiKey ? "Keep saved API key" : "Clear saved API key"}
              onClick={() => {
                setClearApiKey(!clearApiKey);
                if (!clearApiKey) {
                  setEnabled(false);
                  setWebToolsEnabled(false);
                }
              }}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {connection?.hasKey
            ? `Saved key: ${connection.keyPreview}`
            : "The API key is stored in the existing provider settings."}
        </p>
      </div>

      <section aria-labelledby="deepseek-models-heading" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="deepseek-models-heading" className="text-sm font-medium">
            Models
          </h3>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Clear all models"
              title="Clear all models"
              disabled={saving || fetchingModels || models.length === 0}
              onClick={() => setModelText("")}
            >
              <Trash2 aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={fetchingModels || saving || !token}
              onClick={fetchModels}
            >
              {fetchingModels ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <RefreshCw aria-hidden="true" />
              )}
              {fetchingModels ? "Fetching..." : "Fetch models"}
            </Button>
          </div>
        </div>
        <div className="max-h-80 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3">
          <ModelsList models={models} />
        </div>
        <p className="text-xs text-muted-foreground">
          Live model discovery is available after adding an API key.
        </p>
        <details>
          <summary className="cursor-pointer rounded text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Advanced: Edit models manually
          </summary>
          <div className="mt-2 space-y-1">
            <Input
              aria-label="DeepSeek model IDs"
              value={modelText}
              onChange={(event) => setModelText(event.target.value)}
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Separate model IDs with commas. Save to apply manual edits or
              clearing.
            </p>
          </div>
        </details>
      </section>

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          disabled={clearApiKey && !apiKey.trim()}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        Enable DeepSeek for chat
      </label>

      <DeepSeekWebToolsSettings
        enabled={webToolsEnabled}
        canEnable={hasWebToolsKey}
        onChange={setWebToolsEnabled}
      />

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <Button type="submit" disabled={saving || fetchingModels}>
        {saving ? "Saving..." : "Save"}
      </Button>

      {fetchedModels && (
        <ModelPicker
          models={fetchedModels.models}
          failures={fetchedModels.failures}
          existingModels={models}
          connectionId={DEEPSEEK_BUILTIN_KEY}
          saveToForm
          onClose={() => setFetchedModels(null)}
          onSave={async (selectedModels) =>
            setModelText(selectedModels.join(", "))
          }
        />
      )}
    </form>
  );
}

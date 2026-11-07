"use client";

import { ArrowLeft, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type FetchModelsResponse,
  type ProviderSettingsConnection,
  fetchAvailableModels,
  fetchModelsFromTemporaryConnection,
  updateProviderConnection,
} from "@/lib/provider-settings-api";
import { ModelPicker } from "../model-picker";
import { ModelsList } from "../models-list";
import { useToast } from "../toast";

type Protocol = ProviderSettingsConnection["protocol"];
type Capability = ProviderSettingsConnection["capabilities"][number];

export type ProviderFormData = {
  providerId: string;
  connectionId: string;
  protocol: Protocol;
  baseUrl: string;
  apiKey: string;
  clearApiKey: boolean;
  capabilities: Capability[];
  models: string;
  enabled: boolean;
};

export function ConnectionForm({
  mode,
  providerIdLocked,
  token,
  data,
  editingConnectionId,
  keyPreview,
  saving,
  error,
  saved,
  onChange,
  onModelsSaved,
  onSubmit,
  onCancel,
}: {
  mode: "edit" | "create";
  providerIdLocked: boolean;
  token: string | undefined;
  data: ProviderFormData;
  editingConnectionId: string | null;
  keyPreview: string;
  saving: boolean;
  error: string | null;
  saved: boolean;
  onChange: (data: ProviderFormData) => void;
  onModelsSaved: (providers: ProviderSettingsConnection[]) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
}) {
  const [apiKeyFocused, setApiKeyFocused] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] =
    useState<FetchModelsResponse | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const { success, error: showError, toast } = useToast();
  const showKeyPreview =
    keyPreview && !data.apiKey && !data.clearApiKey && !apiKeyFocused;
  const set = <K extends keyof ProviderFormData>(
    key: K,
    value: ProviderFormData[K],
  ) => onChange({ ...data, [key]: value });
  const models = data.models
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  const missingPreviewFields =
    !data.providerId.trim() || !data.baseUrl.trim() || !data.apiKey.trim();
  const invalidProviderId =
    !!data.providerId &&
    !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i.test(data.providerId);
  const invalidConnectionId =
    !!data.connectionId &&
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.connectionId);

  async function fetchModels() {
    if (!token) return;
    setFetchingModels(true);
    setFetchError(null);
    try {
      let result: FetchModelsResponse;
      if (mode === "create") {
        result = await fetchModelsFromTemporaryConnection(token, {
          providerId: data.providerId.trim(),
          protocol: data.protocol,
          baseUrl: data.baseUrl.trim(),
          apiKey: data.apiKey.trim(),
        });
      } else {
        if (!editingConnectionId) return;
        result = await fetchAvailableModels(token, {
          connectionId: editingConnectionId,
        });
      }
      if (result.total === 0) {
        const message =
          mode === "create"
            ? "No models found from this provider."
            : `No models found from connection "${editingConnectionId}".`;
        setFetchError(message);
        toast(message);
        return;
      }
      setFetchedModels(result);
      success(`Found ${result.total} model(s).`);
    } catch (fetchError) {
      const message =
        fetchError instanceof Error
          ? fetchError.message
          : "Failed to fetch models.";
      setFetchError(message);
      showError(message);
    } finally {
      setFetchingModels(false);
    }
  }

  async function importModels(models: string[]) {
    if (mode === "create") {
      set("models", models.join(", "));
      return;
    }
    if (!token || !editingConnectionId)
      throw new Error("Save this connection first.");
    const result = await updateProviderConnection(token, editingConnectionId, {
      models,
    });
    const updated = result.providers.find(
      (connection) => connection.connectionId === editingConnectionId,
    );
    if (updated) onChange({ ...data, models: updated.models.join(", ") });
    onModelsSaved(result.providers);
    success("Models saved successfully.");
  }

  return (
    <form onSubmit={onSubmit} className="max-w-xl space-y-4 pb-14 md:pb-0">
      <div className="mb-5 flex items-start gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Back to connections"
          onClick={onCancel}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <div>
          <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
            {mode === "create" ? "New connection" : "Edit connection"}
          </p>
          <h2 className="text-lg font-semibold">
            {editingConnectionId ?? data.providerId ?? "Provider"}
          </h2>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="provider-id">Provider ID</Label>
        <Input
          id="provider-id"
          required
          disabled={providerIdLocked}
          value={data.providerId}
          onChange={(event) => set("providerId", event.target.value)}
          placeholder="openai"
          pattern="[a-zA-Z0-9]+(?:(?:-|_)[a-zA-Z0-9]+)*"
          aria-invalid={invalidProviderId}
          aria-describedby={invalidProviderId ? "provider-id-error" : undefined}
        />
        {invalidProviderId && (
          <p id="provider-id-error" className="text-xs text-destructive">
            Use letters, numbers, and single hyphens or underscores (no dots).
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="connection-id">Connection ID</Label>
        <Input
          id="connection-id"
          required
          disabled={mode === "edit"}
          value={data.connectionId}
          onChange={(event) => set("connectionId", event.target.value)}
          placeholder="image-openai"
          pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
          aria-invalid={invalidConnectionId}
          aria-describedby={
            invalidConnectionId ? "connection-id-error" : undefined
          }
        />
        {invalidConnectionId && (
          <p id="connection-id-error" className="text-xs text-destructive">
            Use lowercase letters, numbers, and single hyphens.
          </p>
        )}
        {mode === "edit" && (
          <p className="text-xs text-muted-foreground">
            Connection ID cannot be changed after creation.
          </p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="protocol">Protocol</Label>
        <select
          id="protocol"
          value={data.protocol}
          onChange={(event) => set("protocol", event.target.value as Protocol)}
          className="flex h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="responses">Responses / OpenAI chat</option>
          <option value="chat-completions">OpenAI Chat Completions</option>
          <option value="openai-image">OpenAI image</option>
          <option value="gemini">Gemini</option>
        </select>
        <p className="text-xs text-muted-foreground">
          {protocolDescription(data.protocol)}
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="capabilities">Capabilities</Label>
        <select
          id="capabilities"
          value={data.capabilities.join(",")}
          onChange={(event) =>
            set("capabilities", event.target.value.split(",") as Capability[])
          }
          className="flex h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="chat">Chat</option>
          <option value="image">Image</option>
          <option value="video">Video</option>
          <option value="chat,image">Chat and image</option>
          <option value="chat,video">Chat and video</option>
          <option value="image,video">Image and video</option>
          <option value="chat,image,video">Chat, image and video</option>
        </select>
        <p className="text-xs text-muted-foreground">
          API capabilities. Each model is categorized automatically by name.
        </p>
      </div>
      <section aria-labelledby="models-heading" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 id="models-heading" className="text-sm font-medium">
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
              onClick={() => set("models", "")}
            >
              <Trash2 aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={fetchModels}
              disabled={
                saving ||
                fetchingModels ||
                !token ||
                (mode === "create"
                  ? missingPreviewFields
                  : !editingConnectionId || !keyPreview || data.clearApiKey)
              }
              title={
                mode === "create"
                  ? missingPreviewFields
                    ? "Please fill in Provider ID, Protocol, Base URL, and API Key"
                    : "Test this connection and fetch available models"
                  : !editingConnectionId
                    ? "Please save this connection first"
                    : !keyPreview || data.clearApiKey
                      ? "Save an API key before fetching models"
                      : "Fetch available models from this saved connection"
              }
            >
              {fetchingModels ? (
                <Loader2
                  aria-hidden="true"
                  className="animate-spin motion-reduce:animate-none"
                />
              ) : (
                <RefreshCw aria-hidden="true" />
              )}
              {fetchingModels
                ? "Fetching..."
                : mode === "create"
                  ? "Test & Fetch Models"
                  : "Fetch Models"}
            </Button>
          </div>
        </div>
        <div className="max-h-80 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3">
          <ModelsList models={models} />
        </div>
        <p className="text-xs text-muted-foreground">
          {mode === "create"
            ? "Test with the current connection details. Selected models are saved when you save this connection."
            : "Fetch uses this connection's saved URL and API key."}
        </p>
        <details>
          <summary className="cursor-pointer rounded text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Advanced: Edit models manually
          </summary>
          <div className="mt-2 space-y-1">
            <Label htmlFor="models-raw" className="sr-only">
              Model IDs
            </Label>
            <Input
              id="models-raw"
              value={data.models}
              onChange={(event) => set("models", event.target.value)}
              placeholder="gpt-6-sol, gpt-image-2"
              className="font-mono text-xs"
            />
            <p className="text-xs text-muted-foreground">
              Separate model IDs with commas. Save to apply manual edits or
              clearing.
            </p>
          </div>
        </details>
        {fetchError && (
          <p role="alert" className="text-sm text-destructive">
            {fetchError}
          </p>
        )}
      </section>
      <div className="space-y-2">
        <Label htmlFor="base-url">Base URL</Label>
        <Input
          id="base-url"
          type="url"
          required
          value={data.baseUrl}
          onChange={(event) => set("baseUrl", event.target.value)}
          placeholder="https://api.example.com/v1"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="api-key">API Key</Label>
        <div className="flex gap-2">
          <Input
            id="api-key"
            type={showKeyPreview ? "text" : "password"}
            autoComplete="new-password"
            aria-describedby="api-key-help"
            value={showKeyPreview ? keyPreview : data.apiKey}
            onFocus={() => setApiKeyFocused(true)}
            onBlur={() => setApiKeyFocused(false)}
            onChange={(event) =>
              onChange({
                ...data,
                apiKey: event.target.value,
                clearApiKey: false,
              })
            }
            placeholder={
              keyPreview ? "Enter a replacement key" : "Enter API key"
            }
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Clear API key"
            title="Clear API key"
            disabled={!data.apiKey && (!keyPreview || data.clearApiKey)}
            onClick={() => onChange({ ...data, apiKey: "", clearApiKey: true })}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
        <p id="api-key-help" className="text-xs text-muted-foreground">
          {keyPreview
            ? "Click the field to replace the saved key. Leave blank to keep it."
            : "Enter your provider API key."}
        </p>
        {data.clearApiKey && (
          <p className="text-xs text-destructive">
            The saved key will be removed when you save.
          </p>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={data.enabled}
          onChange={(event) => set("enabled", event.target.checked)}
        />
        Enable this connection
      </label>
      {(error || saved) &&
        (error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : (
          <output className="text-sm text-emerald-700 dark:text-emerald-400">
            Provider settings saved.
          </output>
        ))}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={saving || fetchingModels}>
          {saving ? "Saving..." : "Save"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
      {fetchedModels && (
        <ModelPicker
          models={fetchedModels.models}
          failures={fetchedModels.failures}
          existingModels={models}
          connectionId={editingConnectionId ?? data.providerId}
          saveToForm={mode === "create"}
          onClose={() => setFetchedModels(null)}
          onSave={importModels}
        />
      )}
    </form>
  );
}

function protocolDescription(protocol: Protocol) {
  if (protocol === "responses")
    return "Streaming chat route compatible with OpenAI responses.";
  if (protocol === "chat-completions")
    return "Streaming chat route compatible with OpenAI Chat Completions.";
  if (protocol === "openai-image")
    return "Image generation route using the OpenAI image format.";
  return "Gemini API route for chat or image generation.";
}

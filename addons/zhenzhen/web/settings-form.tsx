"use client";

import { Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { ZHENZHEN_CONFIG as CONFIG, ZHENZHEN_CONNECTIONS } from "../config.js";
import { classifyZhenzhenModel as classifyModel } from "../models.js";
import {
  ZHENZHEN_VIDEO_MODEL_IDS,
  getZhenzhenVideoModel,
} from "../server/video-models.js";
import type {
  FetchModelsResponse,
  SettingsConnection as ProviderSettingsConnection,
  SettingsPatch as ProviderSettingsPatch,
  SettingsHost,
} from "./settings-host.js";
const ZHENZHEN_BUILTIN_KEY = "builtin:zhenzhen";
const DEFAULT_MODELS = [
  "zhenzhen-image-g-v2.6-sunburst",
  "zhenzhen-image-g-v2.6-lowprice",
  "zhenzhen-image-g-v2.6-flare",
];

export function ZhenzhenSettingsForm({
  host,
  connections,
  token,
  onSave,
}: {
  host: SettingsHost;
  connections: ProviderSettingsConnection[];
  token: string | undefined;
  onSave: (values: ProviderSettingsPatch[]) => Promise<void>;
}) {
  const {
    Button,
    Input,
    ModelsList,
    ModelPicker,
    fetchAvailableModels,
    fetchModelsFromTemporaryConnection,
  } = host;
  const connection = connections.find((item) => item.hasKey);
  const [apiKey, setApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [modelText, setModelText] = useState(
    (connections.length
      ? connections.flatMap((item) => item.models)
      : DEFAULT_MODELS
    ).join(", "),
  );
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      ZHENZHEN_CONNECTIONS.map((config) => [
        config.connectionId,
        connections.find((item) => item.connectionId === config.connectionId)
          ?.enabled ?? false,
      ]),
    ),
  );
  const [catalogMode, setCatalogMode] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] =
    useState<FetchModelsResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const models = [
    ...new Set(
      modelText
        .split(",")
        .map((model) => model.trim())
        .filter(Boolean),
    ),
  ];

  async function fetchModels() {
    setCatalogMode(false);
    if (!token) return;
    setFetchingModels(true);
    setError(null);
    try {
      const result = apiKey.trim()
        ? await fetchModelsFromTemporaryConnection(token, {
            providerId: CONFIG.providerId,
            protocol: CONFIG.protocol,
            baseUrl: CONFIG.baseUrl,
            apiKey: apiKey.trim(),
          })
        : connection?.hasKey && !clearApiKey
          ? await fetchAvailableModels(token, {
              connectionId: connection.connectionId,
            })
          : null;
      if (!result) setError("Enter an API key to fetch models.");
      else if (result.total === 0)
        setError(result.failures[0]?.message ?? "No models found.");
      else setFetchedModels(result);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Failed to fetch ZHENZHEN models.",
      );
    } finally {
      setFetchingModels(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      Object.values(enabled).some(Boolean) &&
      !apiKey.trim() &&
      (!connection?.hasKey || clearApiKey)
    ) {
      setError("Enter an API key before enabling ZHENZHEN.");
      return;
    }
    for (const config of ZHENZHEN_CONNECTIONS) {
      if (
        enabled[config.connectionId] &&
        !models.some((model) => classifyModel(model) === config.capabilities[0])
      ) {
        setError(
          `Select at least one ${config.capabilities[0]} model before enabling ZHENZHEN.`,
        );
        return;
      }
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(
        ZHENZHEN_CONNECTIONS.map((config) => ({
          providerId: config.providerId,
          connectionId: config.connectionId,
          protocol: config.protocol,
          baseUrl: config.baseUrl,
          capabilities: [...config.capabilities],
          models: models.filter(
            (model) => classifyModel(model) === config.capabilities[0],
          ),
          enabled:
            Boolean(enabled[config.connectionId]) &&
            !(clearApiKey && !apiKey.trim()),
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...(clearApiKey && !apiKey.trim() ? { clearApiKey: true } : {}),
        })),
      );
      setApiKey("");
      setClearApiKey(false);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Failed to save ZHENZHEN settings.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="max-w-xl space-y-5">
      <header>
        <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
          Built-in provider
        </p>
        <h2 className="text-lg font-semibold">ZHENZHEN</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          API base URL: {CONFIG.baseUrl}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Chat with streaming and tools. Generate images, GIFs and videos
          through background tasks.
        </p>
        <dl className="mt-3 grid gap-3 border-y py-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Chat protocol</dt>
            <dd>Chat Completions · streaming</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Chat endpoint</dt>
            <dd className="break-all font-mono text-xs">
              POST {CONFIG.baseUrl}/chat/completions
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Image protocol</dt>
            <dd>ZHENZHEN Image API</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Image endpoints</dt>
            <dd className="break-all font-mono text-xs">
              POST {CONFIG.baseUrl}/image/generations
              <br />
              GET {CONFIG.baseUrl}/image/generations/{"{task_id}"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Video protocol</dt>
            <dd>ZHENZHEN Video API</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Video endpoints</dt>
            <dd className="break-all font-mono text-xs">
              POST /v1/videos · /v1/video/generations · /v2/video_generation
              <br />
              GET 对应协议的任务查询路径
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">Model discovery</dt>
            <dd className="break-all font-mono text-xs">
              GET {CONFIG.baseUrl}/models
            </dd>
          </div>
        </dl>
        <div className="mt-3 space-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked disabled readOnly />
            Async image generation
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked disabled readOnly />
            Async video generation
          </label>
          <p className="text-xs text-muted-foreground">
            Fixed by the provider. Image and video tasks are submitted and
            polled automatically; synchronous generation is unavailable.
          </p>
        </div>
      </header>
      <div className="space-y-2">
        <label htmlFor="zhenzhen-api-key" className="text-sm font-medium">
          API key
        </label>
        <div className="flex gap-2">
          <Input
            id="zhenzhen-api-key"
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
              onClick={() => {
                setClearApiKey(!clearApiKey);
                if (!clearApiKey)
                  setEnabled(
                    Object.fromEntries(
                      ZHENZHEN_CONNECTIONS.map((config) => [
                        config.connectionId,
                        false,
                      ]),
                    ),
                  );
              }}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {connection?.hasKey
            ? `Saved key: ${connection.keyPreview}`
            : "Add your ZHENZHEN API key to get started."}
        </p>
      </div>
      <section aria-labelledby="zhenzhen-models-heading" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="zhenzhen-models-heading" className="text-sm font-medium">
            Models
          </h3>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving || fetchingModels}
              onClick={() => {
                setCatalogMode(true);
                setFetchedModels({
                  total: ZHENZHEN_VIDEO_MODEL_IDS.length,
                  raw: [...ZHENZHEN_VIDEO_MODEL_IDS],
                  models: {
                    chat: models.filter(
                      (model) => classifyModel(model) === "chat",
                    ),
                    image: models.filter(
                      (model) => classifyModel(model) === "image",
                    ),
                    video: [...ZHENZHEN_VIDEO_MODEL_IDS],
                  },
                  failures: [],
                });
              }}
            >
              选择内置视频型号
            </Button>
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
          <ModelsList models={models} classify={classifyModel} />
        </div>
        <p className="text-xs text-muted-foreground">
          本地目录包含 {ZHENZHEN_VIDEO_MODEL_IDS.length}{" "}
          个视频生成与超分型号，覆盖 Seedance、Kling、MiniMax、Wan、Vidu
          等系列。选中并保存后，启用的视频型号会出现在 Agent
          和画布中；账户可用性由上游决定。
        </p>
        {models.some(
          (model) =>
            classifyModel(model) === "video" && !getZhenzhenVideoModel(model),
        ) && (
          <output className="text-xs text-muted-foreground">
            以下型号尚未接入，不会注册为可生成模型：
            {models
              .filter(
                (model) =>
                  classifyModel(model) === "video" &&
                  !getZhenzhenVideoModel(model),
              )
              .join("、")}
          </output>
        )}
        <details>
          <summary className="cursor-pointer rounded text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Advanced: Edit models manually
          </summary>
          <div className="mt-2 space-y-1">
            <Input
              aria-label="ZHENZHEN model IDs"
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
      <div className="space-y-2">
        {ZHENZHEN_CONNECTIONS.map((config) => (
          <label
            key={config.connectionId}
            className="flex items-center gap-2 text-sm"
          >
            <input
              type="checkbox"
              checked={Boolean(enabled[config.connectionId])}
              disabled={clearApiKey && !apiKey.trim()}
              onChange={(event) =>
                setEnabled({
                  ...enabled,
                  [config.connectionId]: event.target.checked,
                })
              }
            />
            Enable ZHENZHEN for{" "}
            {config.capabilities[0] === "image"
              ? "images"
              : config.capabilities[0]}
          </label>
        ))}
      </div>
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
          initialCategory={catalogMode ? "video" : "chat"}
          models={fetchedModels.models}
          failures={fetchedModels.failures}
          existingModels={models}
          connectionId={ZHENZHEN_BUILTIN_KEY}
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

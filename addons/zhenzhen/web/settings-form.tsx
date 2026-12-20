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

const capabilityLabels = { chat: "对话", image: "图像", video: "视频" };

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
    ProviderProxyFields,
    ProviderApiKeyField,
    ProviderModelsField,
    parseModelListText,
    ModelsList,
    ModelPicker,
    fetchAvailableModels,
    fetchModelsFromTemporaryConnection,
    Switch,
  } = host;
  const connection = connections.find((item) => item.hasKey);
  const [apiKey, setApiKey] = useState("");
  const [proxy, setProxy] = useState(
    connection?.proxy ?? { mode: "inherit" as const },
  );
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
  const models = [...new Set(parseModelListText(modelText))];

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
      if (!result) setError("输入 API 密钥后可拉取模型。");
      else if (result.total === 0)
        setError(result.failures[0]?.message ?? "未找到模型。");
      else setFetchedModels(result);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "无法拉取 ZHENZHEN 模型。",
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
      setError("启用 ZHENZHEN 前请输入 API 密钥。");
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
          ...(proxy.mode !== "inherit" ? { proxy } : {}),
          ...(clearApiKey && !apiKey.trim() ? { clearApiKey: true } : {}),
        })),
      );
      setApiKey("");
      setClearApiKey(false);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "无法保存 ZHENZHEN 设置。",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="max-w-[760px] rounded-xl border border-border/80 bg-card p-5 space-y-5"
    >
      <header>
        <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
          内置供应商
        </p>
        <h2 className="text-lg font-semibold">ZHENZHEN</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          API 基础地址: {CONFIG.baseUrl}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          支持流式对话与工具调用，以及异步图像、GIF 和视频生成。
        </p>
        <dl className="mt-3 grid gap-3 border-y py-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">对话协议</dt>
            <dd>Chat Completions · 流式</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">对话端点</dt>
            <dd className="break-all font-mono text-xs">
              POST {CONFIG.baseUrl}/chat/completions
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">图像协议</dt>
            <dd>ZHENZHEN Image API</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">图像端点</dt>
            <dd className="break-all font-mono text-xs">
              POST {CONFIG.baseUrl}/image/generations
              <br />
              GET {CONFIG.baseUrl}/image/generations/{"{task_id}"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">视频协议</dt>
            <dd>ZHENZHEN Video API</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">视频端点</dt>
            <dd className="break-all font-mono text-xs">
              POST /v1/videos · /v1/video/generations · /v2/video_generation
              <br />
              GET 对应协议的任务查询路径
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-muted-foreground">模型发现</dt>
            <dd className="break-all font-mono text-xs">
              GET {CONFIG.baseUrl}/models
            </dd>
          </div>
        </dl>
        <div className="mt-3 space-y-2 text-sm">
          <output
            aria-label="异步图片生成 · 自动轮询"
            className="rounded-md bg-muted px-3 py-1.5 text-xs text-muted-foreground"
          >
            异步图片生成 · 自动轮询
          </output>
          <output
            aria-label="异步视频生成 · 自动轮询"
            className="rounded-md bg-muted px-3 py-1.5 text-xs text-muted-foreground"
          >
            异步视频生成 · 自动轮询
          </output>
          <p className="text-xs text-muted-foreground">
            由供应商固定。图像和视频任务会自动提交并轮询，同步生成不可用。
          </p>
        </div>
      </header>
      {connection && ProviderProxyFields ? (
        <ProviderProxyFields
          connection={{ ...connection, proxy, apiKey }}
          onChange={setProxy}
        />
      ) : null}
      <ProviderApiKeyField
        id="zhenzhen-api-key"
        value={apiKey}
        keyPreview={connection?.hasKey ? connection.keyPreview : undefined}
        clearPending={clearApiKey}
        onChange={(value) => {
          setApiKey(value);
          if (value) setClearApiKey(false);
        }}
        onClear={() => {
          setClearApiKey(!clearApiKey);
          if (!clearApiKey)
            setEnabled(
              Object.fromEntries(
                ZHENZHEN_CONNECTIONS.map(({ connectionId }) => [
                  connectionId,
                  false,
                ]),
              ),
            );
        }}
        help={
          connection?.hasKey
            ? `已保存密钥：${connection.keyPreview}`
            : "请先添加 ZHENZHEN API 密钥。"
        }
      />
      <section aria-labelledby="zhenzhen-models-heading" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="zhenzhen-models-heading" className="text-sm font-medium">
            模型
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
              aria-label="清除全部模型"
              title="清除全部模型"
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
              {fetchingModels ? "正在拉取…" : "拉取模型"}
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
        <ProviderModelsField
          aria-label="ZHENZHEN 模型 ID"
          value={modelText}
          onChange={(event) => setModelText(event.target.value)}
        />
      </section>
      <div className="space-y-2">
        {ZHENZHEN_CONNECTIONS.map((config) => (
          <label
            htmlFor={config.connectionId}
            key={config.connectionId}
            className="flex items-center gap-2 text-sm"
          >
            <Switch
              id={config.connectionId}
              aria-label={`启用 ZHENZHEN ${capabilityLabels[config.capabilities[0] ?? "chat"]}`}
              checked={Boolean(enabled[config.connectionId])}
              disabled={clearApiKey && !apiKey.trim()}
              onCheckedChange={(checked) =>
                setEnabled({
                  ...enabled,
                  [config.connectionId]: checked,
                })
              }
            />
            {`启用 ZHENZHEN ${capabilityLabels[config.capabilities[0] ?? "chat"]}`}
          </label>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={saving || fetchingModels}>
        {saving ? "保存中…" : "保存"}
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

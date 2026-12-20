"use client";

import {
  type GenerationModel,
  type ModelGroup,
  type ModelKind,
  type ModelSpec,
  groupGenerationModels,
  matchesModelGroup,
  preferredModelSpec,
  routeProvider,
  routeRequestFields,
} from "@/components/settings/generation-model-groups";
import { SettingsBadge } from "@/components/settings/settings-primitives";
import { ProviderModelLogo } from "@/components/ui/motif/provider-model-logo";
import { SegmentedPlatePicker } from "@/components/ui/motif/resolution-picker";
import { RefreshCw } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { subscribeModelDirectoryChanges } from "@/lib/model-directory-sync";
import {
  type ImageModelInfo,
  type VideoModelInfo,
  fetchImageModels,
  fetchVideoModels,
} from "@/lib/server-api";

type LoadStatus = "idle" | "loading" | "error" | "success";

type DirectoryState<T> = {
  models: T[];
  status: LoadStatus;
  error?: string;
};

const emptyDirectory = <T,>(): DirectoryState<T> => ({
  models: [],
  status: "idle",
});

function useModelDirectory<T extends { id: string }>(
  fetchModels: () => Promise<{ models: T[] }>,
  kind: ModelKind,
) {
  const [directory, setDirectory] = useState<DirectoryState<T>>(emptyDirectory);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    setDirectory((current) => ({ models: current.models, status: "loading" }));
    try {
      const { models } = await fetchModels();
      if (sequence.current !== request) return;
      setDirectory({ models, status: "success" });
    } catch (error) {
      if (sequence.current !== request) return;
      setDirectory((current) => ({
        ...current,
        status: "error",
        error:
          error instanceof Error
            ? error.message
            : `Failed to load ${kind} models.`,
      }));
    }
  }, [fetchModels, kind]);
  useEffect(() => {
    const unsubscribe = subscribeModelDirectoryChanges(() => {
      if (sequence.current > 0) void load();
    });
    return () => {
      if (sequence.current > 0) sequence.current++;
      unsubscribe();
    };
  }, [load]);
  return { directory, load };
}

export function GenerationModelsSection() {
  const [kind, setKind] = useState<ModelKind>("image");
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<
    Partial<
      Record<ModelKind, { groupId: string; specId?: string; query?: string }>
    >
  >({});
  const { directory: images, load: loadImages } = useModelDirectory(
    fetchImageModels,
    "image",
  );
  const { directory: videos, load: loadVideos } = useModelDirectory(
    fetchVideoModels,
    "video",
  );

  useEffect(() => {
    void loadImages();
  }, [loadImages]);

  const directory = kind === "image" ? images : videos;
  const groups = useMemo(
    () => groupGenerationModels(kind, directory.models),
    [kind, directory.models],
  );
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = groups.filter((group) =>
    matchesModelGroup(group, normalizedQuery),
  );
  const current = selection[kind];
  const selectedGroup =
    filtered.find((group) => group.id === current?.groupId) ?? filtered[0];
  const selectedSpec =
    selectedGroup &&
    ((current?.groupId === selectedGroup.id &&
    current?.query === normalizedQuery
      ? selectedGroup.specs.find((spec) => spec.id === current.specId)
      : undefined) ??
      preferredModelSpec(selectedGroup, normalizedQuery));

  function selectKind(nextKind: ModelKind) {
    setKind(nextKind);
    setQuery("");
    if (nextKind === "video" && videos.status === "idle") void loadVideos();
  }

  function selectModel(groupId: string) {
    setSelection((previous) => ({ ...previous, [kind]: { groupId } }));
  }

  function selectSpec(specId: string) {
    if (!selectedGroup) return;
    const groupId = selectedGroup.id;
    setSelection((previous) => ({
      ...previous,
      [kind]: { groupId, specId, query: normalizedQuery },
    }));
  }

  return (
    <section
      aria-labelledby="generation-models-heading"
      className="min-h-[460px] min-w-0 overflow-hidden rounded-xl border border-border/80 bg-card shadow-subtle"
    >
      <h2 id="generation-models-heading" className="sr-only">
        模型目录
      </h2>

      <div className="flex justify-end border-b border-border/70 px-5 py-3">
        <SegmentedPlatePicker
          aria-label="生成模型类型"
          className="w-fit max-w-full"
          options={[
            { value: "image", label: "图像生成" },
            { value: "video", label: "视频生成" },
          ]}
          value={kind}
          onChange={selectKind}
          size="sm"
        />
      </div>

      <output aria-live="polite" className="sr-only">
        {selectedGroup
          ? `当前${kind === "image" ? "图像" : "视频"}模型：${selectedGroup.name}`
          : ""}
      </output>

      <div className="grid min-h-[400px] min-w-0 lg:grid-cols-[256px_minmax(0,1fr)]">
        <div className="min-w-0 border-b border-border/80 bg-sidebar p-3 lg:border-r lg:border-b-0">
          <ModelList
            kind={kind}
            groups={filtered}
            query={query}
            onQueryChange={setQuery}
            selectedId={selectedGroup?.id}
            onSelect={selectModel}
          />
        </div>

        <div className="min-w-0">
          {directory.status === "loading" ? (
            <p aria-live="polite" className="p-5 text-sm text-muted-foreground">
              正在加载{kind === "image" ? "图像" : "视频"}模型…
            </p>
          ) : directory.status === "error" ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 p-5">
              <p className="min-w-0 flex-1 text-sm text-destructive">
                {directory.error}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  void (kind === "image" ? loadImages() : loadVideos())
                }
              >
                <RefreshCw aria-hidden="true" />
                重试
              </Button>
            </div>
          ) : directory.models.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              暂无可用{kind === "image" ? "图像" : "视频"}模型。
            </p>
          ) : selectedGroup && selectedSpec ? (
            <>
              <label
                htmlFor="generation-model-choice"
                className="block border-b border-border/70 p-5 text-sm font-medium lg:hidden"
              >
                {kind === "image" ? "图像生成模型" : "视频生成模型"}
                <Select
                  id="generation-model-choice"
                  value={selectedGroup.id}
                  onChange={(event) => selectModel(event.target.value)}
                  className="mt-1.5"
                >
                  {filtered.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </Select>
              </label>
              <ModelDetails
                key={selectedGroup.id}
                kind={kind}
                group={selectedGroup}
                spec={selectedSpec}
                onSelectSpec={selectSpec}
              />
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function ModelList({
  kind,
  groups,
  query,
  onQueryChange,
  selectedId,
  onSelect,
}: {
  kind: ModelKind;
  groups: ModelGroup[];
  query: string;
  onQueryChange: (query: string) => void;
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}) {
  return (
    <div>
      <Input
        type="search"
        autoComplete="off"
        name="model-search"
        spellCheck={false}
        data-1p-ignore
        data-lpignore="true"
        aria-label="搜索模型"
        placeholder="搜索家族、模型或供应商…"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
      />
      <p className="px-2 py-2 text-xs text-muted-foreground">
        {groups.length} 个模型家族
      </p>
      {query && groups.length === 0 && (
        <div className="flex flex-wrap items-center gap-2 px-2 text-xs text-muted-foreground">
          <p>未找到匹配的模型</p>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => onQueryChange("")}
          >
            清空搜索
          </Button>
        </div>
      )}
      <ul
        aria-label={kind === "image" ? "图像模型家族" : "视频模型家族"}
        className="hidden space-y-1 lg:block"
      >
        {groups.map((group) => (
          <li key={group.id}>
            <button
              type="button"
              aria-pressed={selectedId === group.id}
              onClick={() => onSelect(group.id)}
              className="relative flex min-h-9 w-full min-w-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-muted/70"
            >
              {selectedId === group.id && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-2 left-0 w-[2.5px] rounded-full bg-primary"
                />
              )}
              <ProviderModelLogo
                model={group.iconModel}
                className="size-[18px] shrink-0"
              />
              <span
                className="min-w-0 flex-1 truncate font-medium"
                title={group.name}
              >
                {group.name}
              </span>
              {group.highlights.map((highlight) => (
                <span
                  key={highlight}
                  className="shrink-0 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground"
                >
                  {highlight}
                </span>
              ))}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function imageModeLabel(mode: string) {
  return mode === "text-to-image"
    ? "文生图"
    : mode === "image-to-image"
      ? "图生图"
      : mode;
}

function ModelDetails({
  kind,
  group,
  spec,
  onSelectSpec,
}: {
  kind: ModelKind;
  group: ModelGroup;
  spec: ModelSpec;
  onSelectSpec: (id: string) => void;
}) {
  const model = spec.routes[0];
  const commonDefault =
    new Set(
      spec.routes.map(
        (route) =>
          (route as ImageModelInfo).imageCapabilities?.defaultResolution,
      ),
    ).size <= 1;
  return (
    <article className="min-w-0 divide-y divide-border/70">
      <div className="flex min-w-0 items-start gap-3 p-5">
        <ProviderModelLogo model={model} className="size-8" />
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-semibold">{group.name}</h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>已接入渠道</span>
            {spec.providers.map((provider) => (
              <SettingsBadge key={provider}>{provider}</SettingsBadge>
            ))}
          </div>
          {group.specs.length > 1 && (
            <SegmentedPlatePicker
              aria-label="能力规格"
              className="mt-4 w-fit max-w-full"
              size="sm"
              options={group.specs.map(({ id, label }) => ({
                value: id,
                label,
                title: label,
              }))}
              value={spec.id}
              onChange={onSelectSpec}
            />
          )}
        </div>
      </div>
      {kind === "image" ? (
        <ImageModelDetails
          model={model as ImageModelInfo}
          commonDefault={commonDefault}
        />
      ) : (
        <VideoModelDetails model={model as VideoModelInfo} />
      )}
      <details className="px-5 py-3">
        <summary className="cursor-pointer text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          API 字段与已接入路由
        </summary>
        <ul className="mt-3 divide-y divide-border/70">
          {spec.routes.map((route) => (
            <li key={route.id} className="space-y-1.5 py-3 text-xs">
              <p className="break-all font-medium">
                {routeProvider(route)} · {route.model ?? route.displayName}
              </p>
              <p className="break-all text-muted-foreground">
                {[route.protocol, route.connectionId]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className="break-all font-mono text-muted-foreground">
                {routeRequestFields(route).join(", ") || "未声明请求字段"}
              </p>
              {route.description && (
                <p className="break-words text-muted-foreground">
                  {route.description}
                </p>
              )}
              {(route as ImageModelInfo).imageCapabilities
                ?.defaultResolution && (
                <p className="text-muted-foreground">
                  默认分辨率：
                  {
                    (route as ImageModelInfo).imageCapabilities
                      ?.defaultResolution
                  }
                </p>
              )}
            </li>
          ))}
        </ul>
      </details>
    </article>
  );
}

function ImageModelDetails({
  model,
  commonDefault,
}: { model: ImageModelInfo; commonDefault: boolean }) {
  const capabilities = model.imageCapabilities;

  return (
    <div className="divide-y divide-border/70">
      {!capabilities && <UnknownCapabilities />}
      <DetailSection title="生成能力">
        <PropertyList
          rows={[
            {
              label: "提示词",
              value: <RequiredLabel />,
            },
            {
              label: "生成模式",
              value:
                capabilities?.inputModes === undefined
                  ? "未声明"
                  : capabilities.inputModes.length
                    ? capabilities.inputModes.map(imageModeLabel).join(", ")
                    : "未声明模式",
            },
            ...(capabilities?.inputModes?.includes("image-to-image")
              ? [
                  {
                    label: "参考图",
                    value: (
                      <span className="flex flex-wrap items-center gap-2">
                        <span>图生图时必填</span>
                        <RequiredLabel />
                        {capabilities.maxInputImages !== undefined && (
                          <span className="text-muted-foreground">
                            最多 {capabilities.maxInputImages} 张
                          </span>
                        )}
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </DetailSection>

      <DetailSection title="输出规格">
        <PropertyList
          rows={[
            {
              label: "输出格式",
              value: declaredList(capabilities?.outputFormats),
            },
            ...(capabilities !== undefined
              ? [
                  {
                    label: "可选择输出格式",
                    value: supportLabel(capabilities.outputFormats.length > 1),
                  },
                ]
              : []),
            {
              label: "单次最多输出",
              value:
                capabilities?.maxOutputs !== undefined
                  ? `每次最多 ${capabilities.maxOutputs} 个`
                  : "未声明",
            },
          ]}
        />
      </DetailSection>

      <DetailSection title="参数选项">
        <PropertyList
          rows={[
            ...(capabilities?.layerDecomposition
              ? [{ label: "拆图层", value: supportLabel(true) }]
              : []),
            { label: "画质", value: declaredList(capabilities?.qualities) },
            {
              label: "分辨率",
              value: (
                <span>
                  {declaredList(capabilities?.resolutions)}
                  {commonDefault && capabilities?.defaultResolution && (
                    <DefaultValue>
                      默认：{capabilities.defaultResolution}
                    </DefaultValue>
                  )}
                </span>
              ),
            },
            {
              label: "画面比例",
              value: declaredList(capabilities?.aspectRatios),
            },
            {
              label: "思考等级",
              value: (
                <span>
                  {declaredList(capabilities?.thinkingLevels)}
                  {capabilities?.defaultThinkingLevel && (
                    <DefaultValue>
                      默认：{capabilities.defaultThinkingLevel}
                    </DefaultValue>
                  )}
                </span>
              ),
            },
            {
              label: "复杂度",
              value: declaredList(capabilities?.complexityLevels),
            },
            {
              label: "输入保真度",
              value: declaredList(capabilities?.inputFidelities),
            },
            ...(capabilities?.supportsCustomSize !== undefined
              ? [
                  {
                    label: "自定义尺寸",
                    value: supportLabel(capabilities.supportsCustomSize),
                  },
                ]
              : []),
            ...(capabilities?.svg && capabilities.outputFormats.includes("svg")
              ? [
                  {
                    label: "SVG",
                    value: supportLabel(true),
                  },
                ]
              : []),
            ...(capabilities?.svg
              ? [
                  {
                    label: "SVG 模式",
                    value: declaredList(
                      capabilities.svg.modes.map(imageModeLabel),
                    ),
                  },
                  {
                    label: "SVG 绘图模型",
                    value: (
                      <span className="flex flex-wrap items-center gap-2">
                        <span>{capabilities.svg.model ?? "未声明"}</span>
                        {capabilities.svg.modelRequired && <RequiredLabel />}
                      </span>
                    ),
                  },
                  {
                    label: "SVG 推理强度",
                    value: declaredList(capabilities.svg.reasoningEfforts),
                  },
                ]
              : []),
            ...(capabilities?.gif && capabilities.outputFormats.includes("gif")
              ? [
                  {
                    label: "GIF 动画",
                    value: (
                      <span className="flex flex-wrap items-center gap-2">
                        {supportLabel(true)}
                        {capabilities?.gif && (
                          <span>
                            {capabilities.gif.frameCountRange.join("–")} frames,
                            from {capabilities.gif.minFrameDurationMs} ms
                            {capabilities.gif.frameDurationStepMs
                              ? ` in ${capabilities.gif.frameDurationStepMs} ms steps`
                              : ""}
                          </span>
                        )}
                      </span>
                    ),
                  },
                ]
              : []),
            ...(capabilities?.gif
              ? [
                  {
                    label: "GIF 动画模式",
                    value: declaredList(
                      capabilities.gif.modes.map(imageModeLabel),
                    ),
                  },
                ]
              : []),
          ]}
        />
      </DetailSection>
    </div>
  );
}

function VideoModelDetails({ model }: { model: VideoModelInfo }) {
  if (!model.capabilities && !model.limits) return <UnknownCapabilities />;
  const capabilities = model.capabilities;
  const limits = model.limits;

  return (
    <div className="divide-y divide-border/70">
      <DetailSection title="生成能力">
        <PropertyList
          rows={[
            { label: "提示词", value: <RequiredLabel /> },
            {
              label: "文生视频",
              value: supportLabel(capabilities?.textToVideo),
            },
            {
              label: "图生视频",
              value: (
                <span className="flex flex-wrap items-center gap-2">
                  {supportLabel(capabilities?.imageToVideo)}
                  {capabilities?.imageToVideo && (
                    <>
                      <span>此模式需要参考图</span>
                      <RequiredLabel />
                      {limits?.maxInputImages !== undefined && (
                        <span className="text-muted-foreground">
                          最多 {limits.maxInputImages}
                        </span>
                      )}
                    </>
                  )}
                </span>
              ),
            },
            {
              label: "视频编辑",
              value: (
                <span className="flex flex-wrap items-center gap-2">
                  {supportLabel(capabilities?.videoToVideo)}
                  {capabilities?.videoToVideo && (
                    <>
                      <span>此模式需要源视频</span>
                      <RequiredLabel />
                    </>
                  )}
                </span>
              ),
            },
            {
              label: "音频生成",
              value: supportLabel(capabilities?.audio),
            },
          ]}
        />
      </DetailSection>

      <DetailSection title="限制与配额">
        <PropertyList
          rows={[
            {
              label: "时长",
              value: limits ? (
                <span>
                  {limits.durationMode === "auto"
                    ? "自动"
                    : limits.allowedDurations?.length
                      ? `${limits.allowedDurations.join(", ")} 秒`
                      : limits.maxDuration !== undefined
                        ? `最多 ${limits.maxDuration} 秒`
                        : "未声明"}
                  {limits.defaultDuration !== undefined && (
                    <DefaultValue>
                      默认：{limits.defaultDuration} 秒
                    </DefaultValue>
                  )}
                </span>
              ) : (
                "未声明"
              ),
            },
            {
              label: "分辨率",
              value: limits ? (
                <span>
                  {declaredList(limits.allowedResolutions)}
                  {limits.maxResolution !== undefined && (
                    <DefaultValue>Maximum: {limits.maxResolution}</DefaultValue>
                  )}
                </span>
              ) : (
                "未声明"
              ),
            },
            {
              label: "画面比例",
              value: declaredList(limits?.allowedAspectRatios),
            },
            {
              label: "最多参考图",
              value:
                limits?.maxInputImages !== undefined
                  ? String(limits.maxInputImages)
                  : "未声明",
            },
          ]}
        />
      </DetailSection>
    </div>
  );
}

function DetailSection({
  title,
  children,
}: { title: string; children: ReactNode }) {
  return (
    <section className="px-5 py-3">
      <h4 className="text-sm font-semibold">{title}</h4>
      {children}
    </section>
  );
}

function PropertyList({
  rows,
  className = "",
}: {
  rows: Array<{ label: string; value: ReactNode }>;
  className?: string;
}) {
  return (
    <dl className={`divide-y divide-border/70 ${className}`}>
      {rows.map((row) => (
        <div
          key={row.label}
          className="grid min-w-0 grid-cols-[minmax(7rem,0.8fr)_minmax(0,1.4fr)] gap-3 py-2 text-sm max-sm:grid-cols-1 max-sm:gap-1"
        >
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="min-w-0 break-words text-foreground">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function UnknownCapabilities() {
  return (
    <p className="border-t border-border pt-4 text-sm text-muted-foreground">
      该模型未声明详细能力。
    </p>
  );
}

function RequiredLabel() {
  return (
    <span className="inline-flex rounded-sm border border-destructive/30 px-1.5 py-0.5 text-[11px] font-medium text-destructive">
      必填
    </span>
  );
}

function SupportLabel({ value }: { value: boolean | undefined }) {
  const label = value === undefined ? "未声明" : value ? "支持" : "不支持";
  return (
    <span
      className={`inline-flex rounded-sm border px-1.5 py-0.5 text-[11px] font-medium ${
        value === undefined
          ? "border-border text-muted-foreground"
          : value
            ? "border-emerald-700/25 text-emerald-800 dark:text-emerald-300"
            : "border-border text-muted-foreground"
      }`}
    >
      {label}
    </span>
  );
}

function supportLabel(value?: boolean) {
  return <SupportLabel value={value} />;
}

function DefaultValue({ children }: { children: ReactNode }) {
  return (
    <span className="ml-2 inline-flex text-xs text-muted-foreground">
      {children}
    </span>
  );
}

function declaredList(values?: readonly unknown[]) {
  if (values === undefined) return "未声明";
  return values.length ? values.join(", ") : "无显式选项";
}

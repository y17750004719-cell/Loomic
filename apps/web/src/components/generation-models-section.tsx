"use client";

import { RefreshCw } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  type ImageModelInfo,
  type VideoModelInfo,
  fetchImageModels,
  fetchVideoModels,
} from "@/lib/server-api";

type ModelKind = "image" | "video";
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

export function GenerationModelsSection() {
  const [kind, setKind] = useState<ModelKind>("image");
  const [images, setImages] =
    useState<DirectoryState<ImageModelInfo>>(emptyDirectory);
  const [videos, setVideos] =
    useState<DirectoryState<VideoModelInfo>>(emptyDirectory);
  const [selectedImageId, setSelectedImageId] = useState("");
  const [selectedVideoId, setSelectedVideoId] = useState("");

  const loadImages = useCallback(async () => {
    setImages((current) => ({ models: current.models, status: "loading" }));
    try {
      const { models } = await fetchImageModels();
      setImages({ models, status: "success" });
      setSelectedImageId((current) =>
        models.some((model) => model.id === current)
          ? current
          : (models[0]?.id ?? ""),
      );
    } catch (error) {
      setImages((current) => ({
        ...current,
        status: "error",
        error:
          error instanceof Error
            ? error.message
            : "Failed to load image models.",
      }));
    }
  }, []);

  const loadVideos = useCallback(async () => {
    setVideos((current) => ({ models: current.models, status: "loading" }));
    try {
      const { models } = await fetchVideoModels();
      setVideos({ models, status: "success" });
      setSelectedVideoId((current) =>
        models.some((model) => model.id === current)
          ? current
          : (models[0]?.id ?? ""),
      );
    } catch (error) {
      setVideos((current) => ({
        ...current,
        status: "error",
        error:
          error instanceof Error
            ? error.message
            : "Failed to load video models.",
      }));
    }
  }, []);

  useEffect(() => {
    void loadImages();
  }, [loadImages]);

  const directory = kind === "image" ? images : videos;
  const selectedId = kind === "image" ? selectedImageId : selectedVideoId;
  const selectedModel = directory.models.find(
    (model) => model.id === selectedId,
  );

  function selectKind(nextKind: ModelKind) {
    setKind(nextKind);
    if (nextKind === "video" && videos.status === "idle") void loadVideos();
  }

  function selectModel(id: string) {
    if (kind === "image") setSelectedImageId(id);
    else setSelectedVideoId(id);
  }

  return (
    <section aria-labelledby="generation-models-heading" className="min-w-0">
      <h2 id="generation-models-heading" className="mb-1 text-lg font-semibold">
        Generation models
      </h2>
      <p className="mb-5 text-sm text-muted-foreground">
        Browse the capabilities declared by the available image and video
        models.
      </p>

      <fieldset className="inline-flex rounded-md border border-border p-0.5">
        <legend className="sr-only">Generation model type</legend>
        <button
          type="button"
          aria-pressed={kind === "image"}
          onClick={() => selectKind("image")}
          className={kindButtonClass(kind === "image")}
        >
          Image generation
        </button>
        <button
          type="button"
          aria-pressed={kind === "video"}
          onClick={() => selectKind("video")}
          className={kindButtonClass(kind === "video")}
        >
          Video generation
        </button>
      </fieldset>

      <output aria-live="polite" className="sr-only">
        {selectedModel
          ? `Showing ${kind} model: ${selectedModel.displayName}`
          : ""}
      </output>

      <div className="mt-5 grid min-w-0 gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="hidden min-w-0 lg:block">
          <ModelList
            kind={kind}
            models={directory.models}
            selectedId={selectedId}
            onSelect={selectModel}
          />
        </div>

        <div className="min-w-0 lg:border-l lg:border-border lg:pl-5">
          {directory.status === "loading" ? (
            <p
              aria-live="polite"
              className="py-4 text-sm text-muted-foreground"
            >
              Loading {kind} models...
            </p>
          ) : directory.status === "error" ? (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 py-4"
            >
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
                Retry
              </Button>
            </div>
          ) : directory.models.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              No {kind} models are currently available.
            </p>
          ) : selectedModel ? (
            <>
              <label className="mb-4 block text-sm font-medium lg:hidden">
                {kind === "image"
                  ? "Image generation model"
                  : "Video generation model"}
                <select
                  value={selectedId}
                  onChange={(event) => selectModel(event.target.value)}
                  className="mt-1.5 flex h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {directory.models.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.displayName} ({model.providerId ?? model.provider})
                    </option>
                  ))}
                </select>
              </label>
              <ModelDetails kind={kind} model={selectedModel} />
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function kindButtonClass(selected: boolean) {
  return `min-h-9 rounded px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
    selected
      ? "bg-muted font-medium text-foreground"
      : "text-muted-foreground hover:text-foreground"
  }`;
}

function ModelList({
  kind,
  models,
  selectedId,
  onSelect,
}: {
  kind: ModelKind;
  models: Array<ImageModelInfo | VideoModelInfo>;
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  if (models.length === 0) return null;

  return (
    <ul
      aria-label={`${kind} models`}
      className="divide-y divide-border border-y border-border"
    >
      {models.map((model) => {
        const summary =
          kind === "image"
            ? imageSummary((model as ImageModelInfo).imageCapabilities)
            : videoSummary((model as VideoModelInfo).capabilities);
        return (
          <li key={model.id}>
            <button
              type="button"
              aria-pressed={selectedId === model.id}
              onClick={() => onSelect(model.id)}
              className={`flex min-h-16 w-full min-w-0 items-center gap-3 px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                selectedId === model.id
                  ? "bg-muted/70 text-foreground"
                  : "hover:bg-muted/40"
              }`}
            >
              <ModelIcon model={model} />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-medium">
                  {model.displayName}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {model.providerId ?? model.provider}
                  {summary ? ` · ${summary}` : ""}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ModelIcon({ model }: { model: ImageModelInfo | VideoModelInfo }) {
  if (!model.iconUrl) return null;
  return (
    <img
      src={model.iconUrl}
      alt=""
      width={32}
      height={32}
      onError={(event) => {
        event.currentTarget.style.visibility = "hidden";
      }}
      className="size-8 shrink-0 rounded-sm object-cover"
    />
  );
}

function imageSummary(capabilities: ImageModelInfo["imageCapabilities"]) {
  if (!capabilities) return "";
  const modes = capabilities.inputModes?.map(imageModeLabel) ?? [];
  return [...modes, ...(capabilities.resolutions?.slice(0, 1) ?? [])].join(
    " · ",
  );
}

function videoSummary(capabilities: VideoModelInfo["capabilities"]) {
  if (!capabilities) return "";
  return [
    capabilities.textToVideo ? "Text-to-video" : "",
    capabilities.imageToVideo ? "Image-to-video" : "",
    capabilities.videoToVideo ? "Video editing" : "",
  ]
    .filter(Boolean)
    .slice(0, 2)
    .join(" · ");
}

function imageModeLabel(mode: string) {
  return mode === "text-to-image"
    ? "Text-to-image"
    : mode === "image-to-image"
      ? "Image editing"
      : mode;
}

function ModelDetails({
  kind,
  model,
}: {
  kind: ModelKind;
  model: ImageModelInfo | VideoModelInfo;
}) {
  return (
    <article className="min-w-0">
      <div className="flex min-w-0 items-start gap-3 border-b border-border pb-4">
        <ModelIcon model={model} />
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-semibold">
            {model.displayName}
          </h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {model.providerId ?? model.provider}
          </p>
          {model.description && (
            <p className="mt-3 break-words text-sm leading-5 text-foreground/80">
              {model.description}
            </p>
          )}
        </div>
      </div>
      {kind === "image" ? (
        <ImageModelDetails model={model as ImageModelInfo} />
      ) : (
        <VideoModelDetails model={model as VideoModelInfo} />
      )}
    </article>
  );
}

function ImageModelDetails({ model }: { model: ImageModelInfo }) {
  const capabilities = model.imageCapabilities;

  return (
    <div className="space-y-5 pt-4">
      {!capabilities && <UnknownCapabilities />}
      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
          Generation
        </h4>
        <PropertyList
          rows={[
            {
              label: "Prompt",
              value: <RequiredLabel />,
            },
            {
              label: "Modes",
              value:
                capabilities?.inputModes === undefined
                  ? "Undeclared"
                  : capabilities.inputModes.length
                    ? capabilities.inputModes.map(imageModeLabel).join(", ")
                    : "No declared modes",
            },
            ...(capabilities?.inputModes?.includes("image-to-image")
              ? [
                  {
                    label: "Reference images",
                    value: (
                      <span className="flex flex-wrap items-center gap-2">
                        <span>Required for image editing</span>
                        <RequiredLabel />
                        {capabilities.maxInputImages !== undefined && (
                          <span className="text-muted-foreground">
                            Up to {capabilities.maxInputImages}
                          </span>
                        )}
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </div>

      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
          Output
        </h4>
        <PropertyList
          rows={[
            {
              label: "Formats",
              value: declaredList(capabilities?.outputFormats),
            },
            ...(model.supportsOutputFormat !== undefined
              ? [
                  {
                    label: "Output format selection",
                    value: supportLabel(model.supportsOutputFormat),
                  },
                ]
              : []),
            {
              label: "Maximum outputs",
              value:
                capabilities?.maxOutputs !== undefined
                  ? `Up to ${capabilities.maxOutputs} per request`
                  : "Undeclared",
            },
          ]}
        />
      </div>

      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
          Options
        </h4>
        <PropertyList
          rows={[
            { label: "Quality", value: declaredList(capabilities?.qualities) },
            {
              label: "Resolution",
              value: (
                <span>
                  {declaredList(capabilities?.resolutions)}
                  {capabilities?.defaultResolution && (
                    <DefaultValue>
                      Default: {capabilities.defaultResolution}
                    </DefaultValue>
                  )}
                </span>
              ),
            },
            {
              label: "Aspect ratios",
              value: declaredList(capabilities?.aspectRatios),
            },
            {
              label: "Thinking level",
              value: (
                <span>
                  {declaredList(capabilities?.thinkingLevels)}
                  {capabilities?.defaultThinkingLevel && (
                    <DefaultValue>
                      Default: {capabilities.defaultThinkingLevel}
                    </DefaultValue>
                  )}
                </span>
              ),
            },
            {
              label: "Complexity",
              value: declaredList(capabilities?.complexityLevels),
            },
            {
              label: "Input fidelity",
              value: declaredList(capabilities?.inputFidelities),
            },
            ...(capabilities?.supportsCustomSize !== undefined
              ? [
                  {
                    label: "Custom size",
                    value: supportLabel(capabilities.supportsCustomSize),
                  },
                ]
              : []),
            ...(capabilities?.svg || model.supportsSvgOutput !== undefined
              ? [
                  {
                    label: "SVG",
                    value: supportLabel(model.supportsSvgOutput ?? true),
                  },
                ]
              : []),
            ...(capabilities?.svg
              ? [
                  {
                    label: "SVG modes",
                    value: declaredList(
                      capabilities.svg.modes.map(imageModeLabel),
                    ),
                  },
                  {
                    label: "SVG author model",
                    value: (
                      <span className="flex flex-wrap items-center gap-2">
                        <span>{capabilities.svg.model ?? "Undeclared"}</span>
                        {capabilities.svg.modelRequired && <RequiredLabel />}
                      </span>
                    ),
                  },
                  {
                    label: "SVG reasoning effort",
                    value: declaredList(capabilities.svg.reasoningEfforts),
                  },
                ]
              : []),
            ...(capabilities?.gif || model.supportsGifAnimation !== undefined
              ? [
                  {
                    label: "Animated GIF",
                    value: (
                      <span className="flex flex-wrap items-center gap-2">
                        {supportLabel(model.supportsGifAnimation ?? true)}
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
                    label: "Animated GIF modes",
                    value: declaredList(
                      capabilities.gif.modes.map(imageModeLabel),
                    ),
                  },
                ]
              : []),
          ]}
        />
      </div>

      {(model.protocol || capabilities?.requestFields?.length) && (
        <details className="border-t border-border pt-3">
          <summary className="cursor-pointer text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            API fields
          </summary>
          <PropertyList
            className="mt-3"
            rows={[
              ...(model.protocol
                ? [{ label: "Protocol", value: model.protocol }]
                : []),
              ...(capabilities?.requestFields?.length
                ? [
                    {
                      label: "Supported request fields",
                      value: capabilities.requestFields.join(", "),
                    },
                  ]
                : []),
            ]}
          />
        </details>
      )}
    </div>
  );
}

function VideoModelDetails({ model }: { model: VideoModelInfo }) {
  if (!model.capabilities && !model.limits) return <UnknownCapabilities />;
  const capabilities = model.capabilities;
  const limits = model.limits;

  return (
    <div className="space-y-5 pt-4">
      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
          Generation
        </h4>
        <PropertyList
          rows={[
            { label: "Prompt", value: <RequiredLabel /> },
            {
              label: "Text-to-video",
              value: supportLabel(capabilities?.textToVideo),
            },
            {
              label: "Image-to-video",
              value: (
                <span className="flex flex-wrap items-center gap-2">
                  {supportLabel(capabilities?.imageToVideo)}
                  {capabilities?.imageToVideo && (
                    <>
                      <span>Reference image required in this mode</span>
                      <RequiredLabel />
                      {limits?.maxInputImages !== undefined && (
                        <span className="text-muted-foreground">
                          Up to {limits.maxInputImages}
                        </span>
                      )}
                    </>
                  )}
                </span>
              ),
            },
            {
              label: "Video-to-video",
              value: (
                <span className="flex flex-wrap items-center gap-2">
                  {supportLabel(capabilities?.videoToVideo)}
                  {capabilities?.videoToVideo && (
                    <>
                      <span>Source video required in this mode</span>
                      <RequiredLabel />
                    </>
                  )}
                </span>
              ),
            },
            {
              label: "Audio generation",
              value: supportLabel(capabilities?.audio),
            },
          ]}
        />
      </div>

      <div>
        <h4 className="mb-2 text-xs font-semibold uppercase text-muted-foreground">
          Limits
        </h4>
        <PropertyList
          rows={[
            {
              label: "Duration",
              value: limits ? (
                <span>
                  {limits.durationMode === "auto"
                    ? "Automatic"
                    : limits.allowedDurations?.length
                      ? `${limits.allowedDurations.join(", ")} seconds`
                      : limits.maxDuration !== undefined
                        ? `Up to ${limits.maxDuration} seconds`
                        : "Undeclared"}
                  {limits.defaultDuration !== undefined && (
                    <DefaultValue>
                      Default: {limits.defaultDuration} seconds
                    </DefaultValue>
                  )}
                </span>
              ) : (
                "Undeclared"
              ),
            },
            {
              label: "Resolution",
              value: limits ? (
                <span>
                  {declaredList(limits.allowedResolutions)}
                  {limits.maxResolution !== undefined && (
                    <DefaultValue>Maximum: {limits.maxResolution}</DefaultValue>
                  )}
                </span>
              ) : (
                "Undeclared"
              ),
            },
            {
              label: "Aspect ratios",
              value: declaredList(limits?.allowedAspectRatios),
            },
            {
              label: "Maximum reference images",
              value:
                limits?.maxInputImages !== undefined
                  ? String(limits.maxInputImages)
                  : "Undeclared",
            },
          ]}
        />
      </div>
    </div>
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
      No detailed capabilities have been declared for this model.
    </p>
  );
}

function RequiredLabel() {
  return (
    <span className="inline-flex rounded-sm border border-destructive/30 px-1.5 py-0.5 text-[11px] font-medium text-destructive">
      Required
    </span>
  );
}

function SupportLabel({ value }: { value: boolean | undefined }) {
  const label =
    value === undefined ? "Undeclared" : value ? "Supported" : "Not supported";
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
  if (values === undefined) return "Undeclared";
  return values.length ? values.join(", ") : "No explicit options";
}

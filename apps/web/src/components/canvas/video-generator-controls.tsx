"use client";
import { Popover } from "@base-ui/react/popover";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { VideoModelInfo } from "../../lib/server-api";
import { mediaModelGroups } from "../media/media-model-groups";
import { ModelSelect } from "../ui/motif/model-select";
import { useComposerBoundary } from "./composer-boundary";
import { GenerateButton } from "./generator-composer";
import { VideoGenerationSettingsForm } from "./video-generation-settings-form";
export type VideoGeneratorControlsProps = {
  providerSettings?: ReactNode;
  enableAudio?: boolean | undefined;
  handleAudioChange?: ((enabled: boolean) => void) | undefined;
  model: string;
  aspectRatio: string;
  duration: number;
  resolution: string;
  loading: boolean;
  error: string | null;
  models: VideoModelInfo[];
  currentModel: VideoModelInfo | undefined;
  durationOptions: readonly number[];
  resolutionOptions: readonly string[];
  currentPriceRate:
    | NonNullable<VideoModelInfo["pricing"]>["rates"][number]
    | undefined;
  showModelDropdown: boolean;
  setShowModelDropdown: Dispatch<SetStateAction<boolean>>;
  showParamsPopover: boolean;
  setShowParamsPopover: Dispatch<SetStateAction<boolean>>;
  handleAspectRatioChange: (ratio: string) => void;
  handleDurationChange: (duration: number) => void;
  handleResolutionChange: (resolution: string) => void;
  handleModelChange: (model: string) => void;
  disabled: boolean;
  onGenerate: () => void;
  portalContainer?: HTMLElement | null;
};
export function VideoGeneratorControls({
  providerSettings,
  enableAudio,
  handleAudioChange,
  model,
  aspectRatio,
  duration,
  resolution,
  loading,
  error,
  models,
  currentModel,
  durationOptions,
  resolutionOptions,
  currentPriceRate,
  showModelDropdown,
  setShowModelDropdown,
  showParamsPopover,
  setShowParamsPopover,
  handleAspectRatioChange,
  handleDurationChange,
  handleResolutionChange,
  handleModelChange,
  disabled,
  onGenerate,
  portalContainer,
}: VideoGeneratorControlsProps) {
  const collisionBoundary = useComposerBoundary();
  const resolutionLabel = currentPriceRate?.displayResolution ?? resolution;
  const paramsLabel = `${aspectRatio} \u00B7 ${currentModel?.limits?.durationMode === "auto" ? "Auto duration" : `${duration}s`} \u00B7 ${resolutionLabel}`;

  return (
    <>
      {models.length === 0 && (
        <p className="mx-4 mb-2 text-xs text-muted-foreground">
          尚未配置可用的视频模型，请先配置视频 Provider。
        </p>
      )}
      {error && (
        <div className="mx-4 mb-2 rounded-lg bg-destructive/10 px-2 py-1.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {currentPriceRate && (
        <div className="mx-4 mb-2 text-[10px] tabular-nums text-muted-foreground">
          {currentPriceRate.displayResolution} ·{" "}
          {currentPriceRate.providerPointsPerSecond}
          {" H3积分/秒 · 约 ¥"}
          {currentPriceRate.cnyPerSecond.min.toFixed(4)}–¥
          {currentPriceRate.cnyPerSecond.max.toFixed(4)}/秒
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-2 pb-2">
        <div className="relative">
          <Popover.Root
            open={showParamsPopover}
            onOpenChange={setShowParamsPopover}
          >
            <Popover.Trigger
              type="button"
              aria-label="视频参数"
              className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-muted"
            >
              <span className="text-foreground">{paramsLabel}</span>
              <svg
                aria-hidden="true"
                className="h-3 w-3 text-muted-foreground"
                viewBox="0 0 12 24"
                fill="currentColor"
              >
                <path d="M8.546 10.33a.4.4 0 0 1 .566 0l.424.424a.4.4 0 0 1 0 .566l-3.041 3.041a.7.7 0 0 1-.99 0l-3.04-3.04a.4.4 0 0 1 0-.567l.423-.424a.4.4 0 0 1 .567 0L6 12.876z" />
              </svg>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Positioner
                collisionBoundary={collisionBoundary}
                side="top"
                align="start"
                sideOffset={4}
                className="z-[110]"
              >
                <Popover.Popup
                  className="nodrag nopan nowheel nokey w-[264px] max-w-[min(calc(100vw-24px),var(--available-width))] max-h-[min(350px,var(--available-height))] overflow-auto rounded-xl border-[0.5px] border-border bg-card p-3 shadow-card"
                  onKeyDown={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                >
                  <VideoGenerationSettingsForm
                    providerSettings={providerSettings}
                    aspectRatio={aspectRatio}
                    duration={duration}
                    resolution={resolution}
                    currentModel={currentModel}
                    durationOptions={durationOptions}
                    resolutionOptions={resolutionOptions}
                    handleAspectRatioChange={handleAspectRatioChange}
                    handleDurationChange={handleDurationChange}
                    handleResolutionChange={handleResolutionChange}
                    enableAudio={enableAudio}
                    handleAudioChange={handleAudioChange}
                  />
                </Popover.Popup>
              </Popover.Positioner>
            </Popover.Portal>
          </Popover.Root>
        </div>

        <div className="flex min-w-0 items-center gap-1">
          <ModelSelect
            ariaLabel="选择视频模型"
            groups={mediaModelGroups(models)}
            value={model}
            onValueChange={handleModelChange}
            open={showModelDropdown}
            onOpenChange={setShowModelDropdown}
            placeholder={model.split("/").pop() || "选择视频模型"}
            triggerClassName="h-8 gap-1 rounded-lg px-2 transition-colors hover:bg-muted"
            collisionBoundary={collisionBoundary}
            portalContainer={portalContainer ?? collisionBoundary}
            side="top"
            align="end"
            sideOffset={4}
          />

          <GenerateButton
            label="生成视频"
            run={onGenerate}
            disabled={disabled}
            loading={loading}
          />
        </div>
      </div>
    </>
  );
}

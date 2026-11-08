import {
  type OpenAIImageOptions,
  getOpenAIImageCapabilities,
} from "@loomic/shared";
import type { ImageProviderSettingsProps } from "../image-settings";

export function OpenAIImageSettings({
  model,
  value,
  onChange,
}: ImageProviderSettingsProps) {
  if (!model) return null;
  const capabilities = getOpenAIImageCapabilities(model.model ?? model.id);
  const input = (value.providerOptions?.openai ?? {}) as OpenAIImageOptions;
  const background = input.background ?? "auto";
  const outputCompression = input.outputCompression ?? 100;
  const complexity = input.complexity ?? "high";
  const frameCount = input.frameCount ?? 9;
  const frameDurationMs = input.frameDurationMs ?? 200;
  const outputFormat = value.outputFormat;
  const update = (patch: OpenAIImageOptions) =>
    onChange({
      ...value,
      ...(patch.background === "transparent" &&
      (outputFormat === "jpg" || outputFormat === "gif")
        ? { outputFormat: "png" }
        : {}),
      providerOptions: { openai: { ...input, ...patch } },
    });
  const handleBackgroundChange = (
    background: OpenAIImageOptions["background"],
  ) => update({ background });
  const handleOutputCompressionChange = (outputCompression: number) =>
    update({ outputCompression });
  const handleComplexityChange = (
    complexity: OpenAIImageOptions["complexity"],
  ) => update({ complexity });
  const handleFrameCountChange = (frameCount: number) => update({ frameCount });
  const handleFrameDurationChange = (frameDurationMs: number) =>
    update({ frameDurationMs });
  return (
    <>
      <fieldset className="mt-5">
        <legend className="mb-2 text-xs font-medium">背景</legend>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
          {(
            [
              ["auto", "自动"],
              ["transparent", "透明"],
              ["opaque", "不透明"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={background === value}
              onClick={() => handleBackgroundChange(value)}
              className={`h-8 rounded-md text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${background === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      {(outputFormat === "jpg" || outputFormat === "webp") && (
        <label className="mt-5 block text-xs">
          <span className="mb-2 flex items-center justify-between font-medium">
            <span>压缩</span>
            <output>{outputCompression}%</output>
          </span>
          <input
            aria-label="输出压缩"
            type="range"
            min={0}
            max={100}
            step={1}
            value={outputCompression}
            onChange={(event) =>
              handleOutputCompressionChange(Number(event.target.value))
            }
            className="w-full accent-foreground"
          />
        </label>
      )}
      {capabilities.supportsComplexity && (
        <fieldset className="mt-5">
          <legend className="mb-2 text-xs font-medium">复杂度</legend>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["low", "低"],
                ["medium", "中"],
                ["high", "高"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={complexity === value}
                onClick={() => handleComplexityChange(value)}
                className={`h-8 rounded-full border text-xs transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${complexity === value ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {outputFormat === "gif" && (
        <div className="mt-5 space-y-4">
          <label className="block text-xs">
            <span className="mb-2 flex items-center justify-between font-medium">
              <span>帧数</span>
              <output>{frameCount}</output>
            </span>
            <input
              aria-label="GIF 帧数"
              type="range"
              min={2}
              max={16}
              step={1}
              value={frameCount}
              onChange={(event) =>
                handleFrameCountChange(Number(event.target.value))
              }
              className="w-full accent-foreground"
            />
          </label>
          <label className="block text-xs">
            <span className="mb-2 flex items-center justify-between font-medium">
              <span>每帧时长</span>
              <output>{frameDurationMs} ms</output>
            </span>
            <input
              aria-label="GIF 每帧时长"
              type="range"
              min={20}
              max={2000}
              step={10}
              value={frameDurationMs}
              onChange={(event) =>
                handleFrameDurationChange(Number(event.target.value))
              }
              className="w-full accent-foreground"
            />
          </label>
        </div>
      )}
    </>
  );
}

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
  const capabilities = getOpenAIImageCapabilities(
    model.capabilityModel ?? model.model ?? model.id,
  );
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
      <label className="mt-5 block text-xs font-medium">
        请求尺寸
        <input
          aria-label="OpenAI 请求尺寸"
          value={input.size ?? ""}
          placeholder="跟随尺寸设置；或填写 auto / 1536x1024"
          onChange={(event) =>
            update({ size: event.target.value || undefined })
          }
          className="mt-2 h-8 w-full rounded-md border border-border bg-transparent px-2 font-mono text-xs"
        />
      </label>
      <label className="mt-5 block text-xs font-medium">
        内容审核
        <select
          aria-label="OpenAI 内容审核"
          value={input.moderation ?? "auto"}
          onChange={(event) =>
            update({
              moderation: event.target
                .value as OpenAIImageOptions["moderation"],
            })
          }
          className="mt-2 h-8 w-full rounded-md border border-border bg-transparent px-2 text-xs"
        >
          <option value="auto">自动</option>
          <option value="low">较宽松</option>
        </select>
      </label>
      {capabilities.inputFidelities.length > 0 && (
        <label className="mt-5 block text-xs font-medium">
          参考图保真度（仅图片编辑）
          <select
            aria-label="参考图保真度"
            value={input.inputFidelity ?? ""}
            onChange={(event) =>
              update({
                inputFidelity: event.target.value
                  ? (event.target.value as "high" | "low")
                  : undefined,
              })
            }
            className="mt-2 h-8 w-full rounded-md border border-border bg-transparent px-2 text-xs"
          >
            <option value="">默认</option>
            {capabilities.inputFidelities.map((level) => (
              <option key={level} value={level}>
                {level === "high" ? "高" : "低"}
              </option>
            ))}
          </select>
        </label>
      )}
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

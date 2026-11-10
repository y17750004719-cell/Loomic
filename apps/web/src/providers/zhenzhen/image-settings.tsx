import {
  ZHENZHEN_IMAGE_QUALITIES,
  type ZhenzhenImageOptions,
  getZhenzhenImageCapabilities,
} from "@loomic/shared";
import type { ImageProviderSettingsProps } from "../image-settings";

export function ZhenzhenImageSettings({
  model,
  value,
  quality = "high",
  onChange,
}: ImageProviderSettingsProps) {
  if (!model) return null;
  const capabilities = getZhenzhenImageCapabilities(model.model ?? model.id);
  const input = (value.providerOptions?.zhenzhen ?? {}) as ZhenzhenImageOptions;
  const format = value.outputFormat;
  const update = (patch: ZhenzhenImageOptions) =>
    onChange({
      ...value,
      ...(patch.background === "transparent" &&
      (format === "jpg" || format === "gif")
        ? { outputFormat: "png" }
        : {}),
      providerOptions: { zhenzhen: { ...input, ...patch } },
    });
  const choices = [
    {
      field: "quality",
      label: "质量",
      selected: input.quality ?? quality,
      options: ZHENZHEN_IMAGE_QUALITIES,
    },
    {
      field: "background",
      label: "背景",
      selected: input.background ?? "auto",
      options: [
        ["auto", "自动"],
        ["transparent", "透明"],
        ["opaque", "不透明"],
      ],
    },
    ...(capabilities.supportsComplexity && format !== "gif"
      ? [
          {
            field: "complexity",
            label: "复杂度",
            selected: input.complexity ?? "high",
            options: [
              ["low", "低"],
              ["medium", "中"],
              ["high", "高"],
            ],
          },
        ]
      : []),
    {
      field: "moderation",
      label: "内容审核",
      selected: input.moderation ?? "low",
      options: [
        ["low", "低"],
        ["auto", "自动"],
      ],
    },
  ];
  return (
    <>
      <label className="mt-5 block text-xs">
        <span className="mb-2 block font-medium">指定尺寸（可选）</span>
        <input
          aria-label="ZHENZHEN 指定尺寸"
          placeholder="auto、16:9 或 1024x1024"
          value={input.size ?? ""}
          onChange={(event) => update({ size: event.target.value })}
          className="h-8 w-full rounded-md border border-border bg-transparent px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        />
        <span className="mt-1 block text-muted-foreground">
          填写后优先使用此尺寸；选择下方比例或分辨率会清除此值。
        </span>
      </label>
      {capabilities.supportsOutputFormat &&
        choices.map(({ field, label, selected, options }) => (
          <fieldset key={field} className="mt-5">
            <legend className="mb-2 text-xs font-medium">{label}</legend>
            <div className="grid grid-cols-3 gap-2">
              {options.map(([key, text]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected === key}
                  onClick={() => update({ [field]: key })}
                  className={`h-8 rounded-md border text-xs transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selected === key ? "border-foreground text-foreground" : "border-border text-muted-foreground"}`}
                >
                  {text}
                </button>
              ))}
            </div>
          </fieldset>
        ))}
      {(format === "jpg" || format === "webp") && (
        <label className="mt-5 block text-xs">
          <span className="mb-2 flex items-center justify-between font-medium">
            <span>压缩</span>
            <output>{input.outputCompression ?? 100}%</output>
          </span>
          <input
            aria-label="输出压缩"
            type="range"
            min={0}
            max={100}
            step={1}
            value={input.outputCompression ?? 100}
            onChange={(event) =>
              update({ outputCompression: Number(event.target.value) })
            }
            className="w-full accent-foreground"
          />
        </label>
      )}
      {format === "gif" && (
        <div className="mt-5 space-y-4">
          <label className="block text-xs">
            <span className="mb-2 flex items-center justify-between font-medium">
              <span>帧数</span>
              <output>{input.frameCount ?? 9}</output>
            </span>
            <input
              aria-label="GIF 帧数"
              type="range"
              min={2}
              max={16}
              step={1}
              value={input.frameCount ?? 9}
              onChange={(event) =>
                update({ frameCount: Number(event.target.value) })
              }
              className="w-full accent-foreground"
            />
          </label>
          <label className="block text-xs">
            <span className="mb-2 block font-medium">每帧时长（ms）</span>
            <input
              aria-label="GIF 每帧时长"
              type="number"
              min={20}
              step={10}
              value={input.frameDurationMs ?? 200}
              onChange={(event) =>
                update({ frameDurationMs: Number(event.target.value) })
              }
              className="h-8 w-full rounded-md border border-border bg-transparent px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            />
          </label>
        </div>
      )}
    </>
  );
}

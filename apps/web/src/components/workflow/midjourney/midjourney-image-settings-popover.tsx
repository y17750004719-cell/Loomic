"use client";

import { useComposerBoundary } from "@/components/canvas/composer-boundary";
import {
  ImageGeneratorDropdownLabel,
  imageGeneratorDropdownClass,
} from "@/components/canvas/image-generator-controls";
import { Input } from "@/components/ui/input";
import { RatioPicker } from "@/components/ui/motif/ratio-picker";
import { SegmentedPlatePicker } from "@/components/ui/motif/resolution-picker";
import { Popover } from "@base-ui/react/popover";
import { type MjParams, mjParamsSchema, mjVersion } from "@loomic/shared";
import { X } from "lucide-react";
import { useEffect, useState } from "react";

const ratios = [
  "1:1",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "21:9",
  "4:5",
  "5:4",
];

export function MidjourneyImageSettingsPopover({
  params,
  change,
}: { params: MjParams; change(patch: Partial<MjParams>): void }) {
  const boundary = useComposerBoundary();
  const version = mjVersion(params.version, params.customVersion ?? "7");
  const [ratioDraft, setRatioDraft] = useState(params.aspectRatio);
  useEffect(() => setRatioDraft(params.aspectRatio), [params.aspectRatio]);
  const qualityOptions = [
    { value: "default", label: "默认" },
    ...version.quality.map((value) => ({ value, label: value })),
  ];
  function commitRatio() {
    const ratio = mjParamsSchema.shape.aspectRatio.safeParse(ratioDraft.trim());
    if (ratio.success) change({ aspectRatio: ratio.data });
    else setRatioDraft(params.aspectRatio);
  }
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label="Midjourney 图像设置"
        className={`${imageGeneratorDropdownClass} gap-1`}
      >
        <ImageGeneratorDropdownLabel>
          <span translate="no" className="notranslate tabular-nums">
            {[
              params.aspectRatio,
              { default: "默认", fast: "Fast", relax: "Relax", turbo: "Turbo" }[
                params.speedMode
              ],
              params.quality ? `${params.quality}x` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </ImageGeneratorDropdownLabel>
      </Popover.Trigger>
      <Popover.Portal container={boundary}>
        <Popover.Positioner
          collisionBoundary={boundary}
          side="top"
          align="start"
          sideOffset={10}
          className="z-[110]"
        >
          <Popover.Popup
            className="nodrag nopan nowheel nokey pointer-events-auto max-h-[min(600px,var(--available-height))] w-[304px] max-w-[min(calc(100vw-24px),var(--available-width))] overflow-y-auto rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-card outline-none"
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <Popover.Title className="text-sm font-semibold">
                图片设置
              </Popover.Title>
              <Popover.Close
                aria-label="关闭图像设置"
                className="rounded p-1 text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </Popover.Close>
            </div>
            <div className="space-y-4">
              <fieldset>
                <legend className="mb-2 text-xs">宽高比 --ar</legend>
                <RatioPicker
                  aria-label="MJ 宽高比"
                  className="grid-cols-5"
                  columns={5}
                  size="sm"
                  options={ratios}
                  value={params.aspectRatio}
                  onChange={(aspectRatio) => change({ aspectRatio })}
                />
              </fieldset>
              <details
                className="text-xs text-muted-foreground"
                open={!ratios.includes(params.aspectRatio) || undefined}
              >
                <summary className="w-fit cursor-pointer rounded py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                  自定义比例
                </summary>
                <Input
                  aria-label="MJ 自定义比例"
                  className="mt-2 h-8 text-xs"
                  placeholder="16:9"
                  translate="no"
                  value={ratioDraft}
                  onChange={(event) => setRatioDraft(event.target.value)}
                  onBlur={commitRatio}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}
                />
              </details>
              <div className="space-y-2">
                <p className="text-xs">速度</p>
                <SegmentedPlatePicker
                  aria-label="MJ 速度"
                  value={params.speedMode}
                  options={[
                    { value: "default", label: "默认" },
                    { value: "fast", label: "Fast" },
                    { value: "relax", label: "Relax" },
                    { value: "turbo", label: "Turbo" },
                  ]}
                  onChange={(speedMode) => change({ speedMode })}
                />
              </div>
              <div className="space-y-2">
                <p className="text-xs">画质 --q</p>
                <SegmentedPlatePicker
                  aria-label="MJ 画质"
                  value={params.quality ?? "default"}
                  options={qualityOptions}
                  maxSegments={5}
                  size={qualityOptions.length >= 5 ? "sm" : "md"}
                  onChange={(value) =>
                    change({
                      quality:
                        value === "default"
                          ? undefined
                          : (value as MjParams["quality"]),
                    })
                  }
                />
              </div>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

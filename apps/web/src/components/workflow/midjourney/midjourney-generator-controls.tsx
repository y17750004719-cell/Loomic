"use client";

import { useComposerBoundary } from "@/components/canvas/composer-boundary";
import { GenerateButton } from "@/components/canvas/generator-composer";
import { imageGeneratorDropdownClass } from "@/components/canvas/image-generator-controls";
import { ModelSelect } from "@/components/ui/motif/model-select";
import type { MjParams } from "@loomic/shared";
import { isMidjourneyModelId, midjourneyVersionOptions } from "@loomic/shared";
import { SlidersHorizontal, Sparkles } from "lucide-react";
import { MidjourneyImageSettingsPopover } from "./midjourney-image-settings-popover";
import { countActiveMidjourneyAdvancedParams } from "./midjourney-param-helpers";

export function MidjourneyGeneratorControls({
  model,
  groups,
  params,
  connections,
  advanced,
  loading,
  disabled,
  changeModel,
  changeParams,
  onAdvanced,
  onGenerate,
  onEdit,
  onSettings,
}: {
  model: string;
  groups: Parameters<typeof ModelSelect>[0]["groups"];
  params: MjParams;
  connections: { connectionId: string; displayName: string }[];
  advanced: boolean;
  loading: boolean;
  disabled: boolean;
  changeModel(model: string): void;
  changeParams(patch: Partial<MjParams>): void;
  onAdvanced(): void;
  onGenerate(): void;
  onEdit?: () => void;
  onSettings?(): void;
}) {
  const boundary = useComposerBoundary();
  const versionOptions = midjourneyVersionOptions().map((item) => ({
    id: item.id,
    name: item.label,
    icon: <Sparkles aria-hidden="true" size={14} className="shrink-0" />,
    keywords: [item.category, item.version],
  }));
  const mjGroups = [
    { id: "midjourney", label: "Midjourney", models: versionOptions },
  ];
  const activeCount = countActiveMidjourneyAdvancedParams(params);
  return (
    <>
      <MidjourneyImageSettingsPopover params={params} change={changeParams} />
      <div className="flex min-w-0 items-center gap-1">
        <ModelSelect
          ariaLabel="选择图像模型"
          groups={[...groups, ...(connections.length ? mjGroups : [])]}
          value={model}
          onValueChange={changeModel}
          placeholder={
            versionOptions.find((option) => option.id === model)?.name ??
            "选择模型"
          }
          triggerClassName={`${imageGeneratorDropdownClass} max-w-48 gap-1.5`}
          collisionBoundary={boundary}
          portalContainer={boundary}
          side="top"
          align="end"
          footer={
            connections.length > 0 &&
            (isMidjourneyModelId(model) || connections.length > 1) && (
              <div className="border-t border-border px-3 py-2 text-xs">
                <div className="mb-1 text-muted-foreground">
                  Midjourney 连接
                </div>
                {connections.length === 1 &&
                (!params.connectionId ||
                  params.connectionId === connections[0]?.connectionId) ? (
                  <div className="flex items-center justify-between">
                    <span>{connections[0]?.displayName} · 自动选择</span>
                    {onSettings && (
                      <button
                        type="button"
                        className="underline"
                        onClick={onSettings}
                      >
                        前往设置
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {connections.map((connection) => (
                      <button
                        key={connection.connectionId}
                        type="button"
                        aria-pressed={
                          params.connectionId === connection.connectionId
                        }
                        className={`rounded-full px-2 py-1 ${params.connectionId === connection.connectionId ? "bg-foreground text-background" : "bg-muted"}`}
                        onClick={() =>
                          changeParams({
                            connectionId: connection.connectionId,
                          })
                        }
                      >
                        {connection.displayName}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          }
        />
        <button
          type="button"
          aria-label="高级设置"
          aria-expanded={advanced}
          onClick={onAdvanced}
          className={`relative grid size-8 shrink-0 place-items-center rounded-lg transition-colors ${advanced ? "bg-foreground/15 text-foreground ring-1 ring-border" : "bg-muted/70 text-foreground hover:bg-muted"}`}
        >
          <SlidersHorizontal aria-hidden="true" size={16} />
          {activeCount > 0 && (
            <span
              translate="no"
              className="notranslate absolute -right-1 -top-1 min-w-4 rounded-full bg-primary px-1 text-center text-[9px] tabular-nums text-primary-foreground"
            >
              {activeCount}
            </span>
          )}
        </button>
        {onEdit && (
          <button
            type="button"
            className="shrink-0 rounded-lg px-2 text-xs"
            onClick={onEdit}
          >
            返回动作
          </button>
        )}
        <GenerateButton
          label="生成图片"
          run={onGenerate}
          loading={loading}
          disabled={disabled}
        />
      </div>
    </>
  );
}

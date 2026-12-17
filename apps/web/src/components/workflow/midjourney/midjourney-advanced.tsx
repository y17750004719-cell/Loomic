"use client";

import {
  type MjParams,
  compileMidjourneyPrompt,
  mjVersion,
} from "@loomic/shared";
import { useState } from "react";
import { MidjourneyCapsuleSlider } from "./midjourney-capsule-slider";
import {
  countActiveMidjourneyAdvancedParams,
  countSecondaryMidjourneyAdvancedParams,
  midjourneySubmissionParams,
  resetMidjourneyAdvancedParams,
} from "./midjourney-param-helpers";
import { MidjourneyReferences } from "./midjourney-references";

function Switch({
  label,
  checked,
  onChange,
}: { label: string; checked: boolean; onChange(value: boolean): void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-10 items-center justify-between gap-3 text-left text-xs"
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={`relative h-6 w-11 rounded-full transition-colors ${checked ? "bg-foreground" : "bg-muted ring-1 ring-border"}`}
      >
        <span
          className={`absolute top-1 size-4 rounded-full bg-background transition-transform ${checked ? "translate-x-6" : "translate-x-1"}`}
        />
      </span>
    </button>
  );
}

function NumericField({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number | undefined;
  min: number;
  max: number;
  disabled?: boolean;
  onChange(value: number | undefined): void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-xs">
      <span>{label}</span>
      <input
        translate="no"
        className="notranslate w-28 rounded-lg border border-border bg-transparent px-2 py-1.5 text-right tabular-nums disabled:opacity-40"
        type="number"
        min={min}
        max={max}
        disabled={disabled}
        value={value ?? ""}
        onChange={(event) =>
          onChange(
            event.target.value === ""
              ? undefined
              : Math.max(min, Math.min(max, Number(event.target.value))),
          )
        }
      />
    </label>
  );
}

function ChoiceRow<T extends string | number>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T | undefined;
  options: readonly { value: T; label: string }[];
  disabled?: boolean;
  onChange(value: T | undefined): void;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-1.5">
      <legend className="text-xs">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          aria-pressed={value === undefined}
          className={`rounded-full px-3 py-1.5 text-xs ${value === undefined ? "bg-foreground text-background" : "bg-muted text-foreground"}`}
          onClick={() => onChange(undefined)}
        >
          默认
        </button>
        {options.map((option) => (
          <button
            type="button"
            key={option.value}
            aria-pressed={value === option.value}
            className={`rounded-full px-3 py-1.5 text-xs ${value === option.value ? "bg-foreground text-background" : "bg-muted text-foreground"}`}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function MidjourneyAdvanced({
  params,
  prompt,
  change,
}: {
  params: MjParams;
  prompt: string;
  change(patch: Partial<MjParams>): void;
}) {
  const [more, setMore] = useState(false);
  const version = mjVersion(params.version, params.customVersion ?? "7");
  const secondary = countSecondaryMidjourneyAdvancedParams(params);
  let preview = "";
  try {
    preview = compileMidjourneyPrompt({
      prompt: prompt || "提示词",
      params: midjourneySubmissionParams(params),
      resolvedAssetUrls: Object.fromEntries(
        [...params.srefItems, ...params.consistencyRefs]
          .filter((r) => r.kind === "asset")
          .map((r) => [r.value, `https://asset-preview.invalid/${r.value}`]),
      ),
    }).compiledPrompt;
  } catch (error) {
    preview = error instanceof Error ? error.message : "参数无效";
  }
  return (
    <div
      data-mj-advanced
      className="mt-2 space-y-4 border-t border-border/60 px-1 pb-1 pt-3"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium text-muted-foreground">高级设置</h3>
        {countActiveMidjourneyAdvancedParams(params) > 0 && (
          <button
            type="button"
            className="text-xs text-muted-foreground hover:text-foreground"
            onClick={() => change(resetMidjourneyAdvancedParams(params))}
          >
            重置
          </button>
        )}
      </div>
      {params.version === "custom" && (
        <label className="flex items-center justify-between gap-3 text-xs">
          自定义版本
          <input
            aria-label="customVersion"
            className="w-2/3 rounded-lg border border-border bg-transparent px-3 py-2"
            value={params.customVersion ?? ""}
            onChange={(event) =>
              change({ customVersion: event.target.value || undefined })
            }
          />
        </label>
      )}
      <MidjourneyReferences params={params} change={change} />
      <div className="space-y-3">
        <MidjourneyCapsuleSlider
          label="风格化程度"
          min={0}
          max={1000}
          value={params.stylize ?? 100}
          onChange={(stylize) => change({ stylize })}
        />
        <MidjourneyCapsuleSlider
          label="多样性"
          min={0}
          max={100}
          value={params.chaos ?? 0}
          onChange={(chaos) => change({ chaos })}
        />
        <MidjourneyCapsuleSlider
          label="怪异度"
          min={0}
          max={3000}
          value={params.weird ?? 0}
          onChange={(weird) => change({ weird })}
        />
      </div>
      {params.personalize && (
        <label className="flex items-center justify-between gap-3 text-xs">
          Profile 码
          <input
            aria-label="personalizeCode"
            className="w-2/3 rounded-lg border border-border bg-transparent px-3 py-2"
            value={params.personalizeCode ?? ""}
            onChange={(event) =>
              change({ personalizeCode: event.target.value || undefined })
            }
          />
        </label>
      )}
      <div className="grid grid-cols-1 gap-x-2 gap-y-1 border-t border-border/60 pt-2 sm:grid-cols-3">
        <Switch
          label={`原始模式 ${version.modern ? "--raw" : "--style raw"}`}
          checked={params.raw ?? true}
          onChange={(raw) => change({ raw })}
        />
        <Switch
          label="无缝平铺 --tile"
          checked={params.tile ?? false}
          onChange={(tile) => change({ tile })}
        />
        <Switch
          label="个性化 --p"
          checked={params.personalize ?? false}
          onChange={(personalize) =>
            change({
              personalize,
              ...(personalize ? {} : { personalizeCode: undefined }),
            })
          }
        />
      </div>
      <button
        type="button"
        aria-expanded={more}
        className="flex w-full items-center justify-between border-t border-border/60 pt-3 text-left text-xs font-medium"
        onClick={() => setMore((value) => !value)}
      >
        <span>更多高级参数 ▾</span>
        {secondary > 0 && (
          <span
            translate="no"
            className="notranslate rounded-full bg-muted px-2 py-0.5 tabular-nums"
          >
            {secondary}
          </span>
        )}
      </button>
      {more && (
        <div className="space-y-4">
          <MidjourneyReferences
            params={params}
            change={change}
            consistencyOnly
          />
          <NumericField
            label="一致性权重"
            min={0}
            max={version.consistency === "cref" ? 100 : 1000}
            value={params.consistencyWeight}
            disabled={!version.consistency}
            onChange={(consistencyWeight) => change({ consistencyWeight })}
          />
          <MidjourneyCapsuleSlider
            label="垫图权重 --iw"
            min={0}
            max={version.iw}
            value={params.iw ?? 1}
            onChange={(iw) => change({ iw })}
          />
          <NumericField
            label="风格权重 --sw"
            min={0}
            max={1000}
            value={params.sw ?? 0}
            onChange={(sw) => change({ sw: sw ?? 0 })}
          />
          <ChoiceRow
            label="风格版本 --sv"
            value={params.sv}
            disabled={!version.sv}
            options={[1, 2, 3, 4, 6].map((value) => ({
              value,
              label: String(value),
            }))}
            onChange={(sv) => change({ sv: sv as MjParams["sv"] })}
          />
          <NumericField
            label="实验度 --exp"
            min={0}
            max={100}
            value={params.exp}
            disabled={!version.modern}
            onChange={(exp) => change({ exp })}
          />
          <NumericField
            label="停止进度 --stop"
            min={10}
            max={100}
            value={params.stop}
            onChange={(stop) => change({ stop })}
          />
          <NumericField
            label="Seed"
            min={0}
            max={4294967295}
            value={params.seed}
            onChange={(seed) => change({ seed })}
          />
          <label className="flex items-center justify-between gap-3 text-xs">
            排除词 --no
            <input
              aria-label="no"
              className="w-2/3 rounded-lg border border-border bg-transparent px-3 py-2"
              value={params.no ?? ""}
              onChange={(event) =>
                change({ no: event.target.value || undefined })
              }
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-xs">
            受控尾部参数
            <input
              aria-label="customArgs"
              className="w-2/3 rounded-lg border border-border bg-transparent px-3 py-2"
              value={params.customArgs ?? ""}
              onChange={(event) =>
                change({ customArgs: event.target.value || undefined })
              }
            />
          </label>
          <ChoiceRow
            label="质量 --q"
            value={params.quality}
            options={(version.quality as readonly string[]).map((value) => ({
              value,
              label: value,
            }))}
            onChange={(quality) =>
              change({ quality: quality as MjParams["quality"] })
            }
          />
          <details>
            <summary className="cursor-pointer text-xs">编译预览</summary>
            <pre
              translate="no"
              className="notranslate mt-2 whitespace-pre-wrap break-all rounded-lg bg-muted/40 p-3 text-xs"
            >
              {preview}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}

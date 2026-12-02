import { Button } from "@/components/ui/button";
import { MAX_IMAGE_EXPAND_DIMENSION } from "@loomic/shared";
import { useLayoutEffect, useRef, useState } from "react";
import {
  type ExpandFrame,
  type ExpandPresetId,
  expandPresets,
  expandScale,
} from "../utils/expand-geometry";

const gap = 12;
const panelWidth = 300;

export function ExpandControlPanel({
  boundary,
  outer,
  preset,
  scale,
  note,
  size,
  sourceLabel,
  sourceLoading,
  unbound,
  error,
  loading,
  submitting,
  canSubmit,
  onPreset,
  onScale,
  onNote,
  onSettings,
  onClose,
  onSubmit,
}: {
  boundary: HTMLElement | null;
  outer: ExpandFrame;
  preset: ExpandPresetId;
  scale: number;
  note: string;
  size?:
    | { outW: number; outH: number; hasPadding: boolean; tooBig: boolean }
    | undefined;
  sourceLabel?: string | undefined;
  sourceLoading: boolean;
  unbound: boolean;
  error: string;
  loading: boolean;
  submitting: boolean;
  canSubmit: boolean;
  onPreset: (preset: ExpandPresetId) => void;
  onScale: (scale: number) => void;
  onNote: (note: string) => void;
  onSettings: (trigger: HTMLElement) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const [bounds, setBounds] = useState({ width: 0, height: 0, panelHeight: 0 });
  const [held, setHeld] = useState<{ left: number; top: number }>();
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const measure = () => {
      const width = boundary?.clientWidth || window.innerWidth;
      const height = boundary?.clientHeight || window.innerHeight;
      const panelHeight = element.offsetHeight;
      setBounds((prior) =>
        prior.width === width &&
        prior.height === height &&
        prior.panelHeight === panelHeight
          ? prior
          : { width, height, panelHeight },
      );
    };
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(measure);
    observer?.observe(element);
    if (boundary) observer?.observe(boundary);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [boundary]);
  const width = Math.min(
    panelWidth,
    Math.max(0, (bounds.width || panelWidth + gap * 2) - gap * 2),
  );
  const right = outer.left + outer.width + gap;
  const left =
    right + width <= bounds.width - gap ? right : outer.left - width - gap;
  const position = held ?? {
    left: Math.max(gap, Math.min(left, bounds.width - width - gap)),
    top: Math.max(
      gap,
      Math.min(outer.top, bounds.height - bounds.panelHeight - gap),
    ),
  };
  return (
    <section
      ref={panel}
      aria-label="扩图面板"
      className="nodrag nopan nowheel pointer-events-auto absolute grid gap-3 overflow-auto overscroll-contain rounded-xl border border-border bg-card p-3 text-sm shadow-card"
      style={{
        ...position,
        width,
        maxHeight: bounds.height
          ? Math.max(0, bounds.height - gap * 2)
          : undefined,
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="grid gap-1">
        <h2 className="font-semibold">扩图</h2>
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {sourceLoading && <span>正在读取来源…</span>}
          {sourceLabel && <span className="break-all">{sourceLabel}</span>}
          <button
            type="button"
            className="text-primary underline underline-offset-2"
            disabled={submitting}
            onClick={(event) => onSettings(event.currentTarget)}
          >
            {unbound ? "未绑定来源 · 去设置" : "切换来源"}
          </button>
        </div>
      </div>
      {expandPresets.map((group, index) => {
        const title = index === 0 ? "通用比例" : "社交媒体";
        return (
          <fieldset key={title} className="min-w-0">
            <legend className="mb-1.5 text-xs text-muted-foreground">
              {title}
            </legend>
            <div className="flex flex-wrap gap-1">
              {group.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="xs"
                  variant={preset === item.id ? "secondary" : "outline"}
                  aria-pressed={preset === item.id}
                  title={"detail" in item ? item.detail : undefined}
                  disabled={!size || submitting}
                  onClick={() => onPreset(item.id)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </fieldset>
        );
      })}
      <label className="grid gap-1">
        <span className="flex justify-between">
          扩展倍数 <span className="tabular-nums">{scale.toFixed(1)}x</span>
        </span>
        <input
          type="range"
          aria-label="扩展倍数"
          className="w-full accent-primary"
          {...expandScale}
          value={scale}
          disabled={!size || submitting}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setHeld(position);
          }}
          onPointerUp={() => setHeld(undefined)}
          onPointerCancel={() => setHeld(undefined)}
          onLostPointerCapture={() => setHeld(undefined)}
          onChange={(event) => onScale(Number(event.currentTarget.value))}
        />
      </label>
      {loading && <output>正在读取原图…</output>}
      {size && (
        <div className="grid gap-1">
          <output
            className={`font-medium tabular-nums ${size.tooBig ? "text-destructive" : ""}`}
          >
            {size.outW} × {size.outH}
          </output>
          {size.tooBig ? (
            <p role="alert" className="text-xs text-destructive">
              输出尺寸超过 {MAX_IMAGE_EXPAND_DIMENSION}px 上限，请缩小扩展范围。
            </p>
          ) : (
            !size.hasPadding && (
              <p className="text-xs text-muted-foreground">
                拖动四边或选择比例和倍数以扩展画面。
              </p>
            )
          )}
        </div>
      )}
      <textarea
        aria-label="扩图描述（选填）"
        placeholder="描述扩展区域的内容（选填，留空将沿用原图自然外延）"
        rows={2}
        className="w-full resize-y rounded-md border border-border bg-background px-2 py-1.5"
        value={note}
        disabled={submitting}
        onChange={(event) => onNote(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.nativeEvent.isComposing &&
            event.keyCode !== 229 &&
            canSubmit
          ) {
            event.preventDefault();
            onSubmit();
          }
        }}
      />
      {note.trim().length > 2000 && (
        <p role="alert" className="text-xs text-destructive">
          扩图描述最多 2000 字。
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={submitting}
          onClick={onClose}
        >
          取消
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!canSubmit}
          onClick={onSubmit}
        >
          {submitting ? "正在准备…" : "生成"}
        </Button>
      </div>
    </section>
  );
}

"use client";

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useComposerBoundary } from "./composer-boundary";

export const imageReferenceSize = "h-16 w-16 rounded-xl";

type ComposerTextInput = {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  placeholder?: string;
  change?: ((value: string) => void) | undefined;
};

function ComposerTextarea({
  label,
  value,
  change,
  disabled,
  placeholder,
  isVideo,
  onEnter,
  showLabel,
  additional,
}: Omit<ComposerTextInput, "id"> & {
  isVideo: boolean;
  onEnter?: (() => void) | undefined;
  showLabel?: boolean;
  additional?: boolean;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(value);
  const composingRef = useRef(false);
  const [isComposing, setIsComposing] = useState(false);
  const prevPropRef = useRef(value);
  const lastCommittedRef = useRef(value);

  useEffect(() => {
    if (value === prevPropRef.current) return;
    prevPropRef.current = value;
    // StoreUpdater can still be catching up with a local edit.
    if (composingRef.current || value === lastCommittedRef.current) return;
    lastCommittedRef.current = value;
    setDraft(value);
  }, [value]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea || isComposing) return;
    textarea.style.height = "auto";
    textarea.style.height = draft
      ? `${Math.min(textarea.scrollHeight, 140)}px`
      : "44px";
  }, [draft, isComposing]);

  const commit = (next: string) => {
    lastCommittedRef.current = next;
    change?.(next);
  };

  return (
    <label
      className={additional ? "block border-t border-border pt-2" : "block"}
    >
      {showLabel && (
        <span className="block text-xs text-muted-foreground">{label}</span>
      )}
      <textarea
        ref={textareaRef}
        aria-label={label}
        value={draft}
        onChange={(event) => {
          const next = event.currentTarget.value;
          setDraft(next);
          if (!composingRef.current && next !== lastCommittedRef.current)
            commit(next);
        }}
        onCompositionStart={() => {
          composingRef.current = true;
          setIsComposing(true);
        }}
        onCompositionEnd={(event) => {
          const next = event.currentTarget.value;
          composingRef.current = false;
          setIsComposing(false);
          setDraft(next);
          commit(next);
        }}
        // Run before the composer's native bubble listener shields the canvas.
        onKeyDownCapture={(event) => {
          if (
            onEnter &&
            event.key === "Enter" &&
            !event.shiftKey &&
            !composingRef.current &&
            !event.nativeEvent.isComposing &&
            event.keyCode !== 229
          ) {
            event.preventDefault();
            if (draft !== lastCommittedRef.current) commit(draft);
            onEnter();
          }
        }}
        placeholder={
          placeholder ?? (showLabel ? undefined : "今天我们要创作什么")
        }
        disabled={disabled}
        style={{ scrollbarWidth: "none" }}
        className={`max-h-[140px] w-full resize-none border-none bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 [&::-webkit-scrollbar]:hidden ${isVideo ? "min-h-[44px] leading-[22px]" : "min-h-[74px] p-1 leading-[18px]"}`}
      />
    </label>
  );
}

export function GeneratorComposer({
  kind = "image",
  position,
  prompt = "",
  onPromptChange,
  onGenerate,
  loading,
  uploading = false,
  blocked = false,
  references,
  textInputs,
  notice,
  children,
}: {
  kind?: "image" | "video";
  position: { x: number; y: number };
  prompt?: string;
  onPromptChange?: (value: string) => void;
  onGenerate?: () => void;
  loading: boolean;
  uploading?: boolean;
  blocked?: boolean;
  references: ReactNode;
  textInputs?: readonly ComposerTextInput[];
  notice?: ReactNode;
  children: ReactNode;
}) {
  const isVideo = kind === "video";
  const ref = useRef<HTMLDivElement>(null);
  const boundary = useComposerBoundary();
  const [bounds, setBounds] = useState<{
    minX: number;
    maxX: number;
    maxY: number;
  }>();
  useEffect(() => {
    const composer = ref.current;
    if (!composer) return;
    const stopEditorKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea, select, [contenteditable]")
      ) {
        event.stopPropagation();
      }
    };
    composer.addEventListener("keydown", stopEditorKeyDown);
    return () => composer.removeEventListener("keydown", stopEditorKeyDown);
  }, []);
  useLayoutEffect(() => {
    const composer = ref.current;
    if (!boundary || !composer) return;
    const measure = () => {
      if (!boundary.clientWidth || !boundary.clientHeight) return;
      const minX = 12 + composer.offsetWidth / 2;
      const maxX = Math.max(minX, boundary.clientWidth - minX);
      const maxY = Math.max(
        12,
        boundary.clientHeight - composer.offsetHeight - 12,
      );
      setBounds((previous) =>
        previous?.minX === minX &&
        previous.maxX === maxX &&
        previous.maxY === maxY
          ? previous
          : { minX, maxX, maxY },
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(boundary);
    observer.observe(composer);
    return () => observer.disconnect();
  }, [boundary]);
  const fields: readonly ComposerTextInput[] = textInputs?.length
    ? textInputs
    : [
        {
          id: "prompt",
          label: "提示词",
          value: prompt,
          change: onPromptChange,
        },
      ];
  return (
    <div
      ref={ref}
      data-generator-composer={kind}
      style={{
        position: "absolute",
        left: bounds
          ? Math.min(bounds.maxX, Math.max(bounds.minX, position.x))
          : position.x,
        top: bounds
          ? Math.min(bounds.maxY, Math.max(12, position.y))
          : position.y,
        transform: "translateX(-50%)",
      }}
      className={`nodrag nopan nowheel nokey pointer-events-auto z-[100] max-h-[calc(100%-24px)] max-w-[calc(100%-24px)] overflow-y-auto border border-border bg-card/95 shadow-card backdrop-blur-lg ${isVideo ? "w-[520px] rounded-[24px]" : "w-[450px] rounded-xl p-2"}`}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      {references &&
        (isVideo ? (
          references
        ) : (
          <div className="mb-1 flex min-w-0 items-center gap-2 overflow-x-auto px-1 py-1">
            {references}
          </div>
        ))}
      <div
        className={`${isVideo ? "px-4 py-3" : ""} ${fields.length > 1 ? "max-h-[min(38vh,280px)] space-y-2 overflow-y-auto" : ""}`}
      >
        {fields.map(({ id, ...input }, index) => (
          <ComposerTextarea
            key={id}
            {...input}
            disabled={blocked || loading || !input.change || !!input.disabled}
            isVideo={isVideo}
            showLabel={index > 0 || input.label !== "提示词"}
            additional={index > 0}
            onEnter={
              textInputs
                ? undefined
                : () => {
                    if (!blocked && !uploading) onGenerate?.();
                  }
            }
          />
        ))}
      </div>
      {notice}
      {isVideo ? (
        children
      ) : (
        <div className="mt-1 flex items-center justify-between gap-2">
          {children}
        </div>
      )}
    </div>
  );
}

export function GenerateButton({
  label,
  run,
  disabled,
  loading,
}: {
  label: string;
  run(): void;
  disabled: boolean;
  loading: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={run}
      disabled={disabled || loading}
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors hover:bg-primary/80 hover:accent-glow disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
    >
      {loading ? (
        <div className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />
      ) : (
        <svg
          aria-hidden="true"
          className="h-3.5 w-[9.3px] shrink-0"
          viewBox="0 0 8 10"
          fill="currentColor"
        >
          <path d="M6.9 4.36H5.385V.76c0-.84-.447-1.01-.991-.38L4 .835.677 4.685c-.457.525-.265.955.422.955h1.517v3.6c0 .84.446 1.01.991.38L4 9.165l3.323-3.85c.456-.525.265-.955-.422-.955" />
        </svg>
      )}
    </button>
  );
}

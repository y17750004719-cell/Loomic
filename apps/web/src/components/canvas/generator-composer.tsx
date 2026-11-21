"use client";

import { type ReactNode, useEffect, useRef } from "react";

export const imageReferenceSize = "h-16 w-16 rounded-xl";

type ComposerTextInput = {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  change?: ((value: string) => void) | undefined;
};

function ComposerTextarea({
  label,
  value,
  change,
  disabled,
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
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = value
      ? `${Math.min(textarea.scrollHeight, 140)}px`
      : "44px";
  }, [value]);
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
        value={value}
        onChange={(event) => change?.(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (onEnter && event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            onEnter();
          }
        }}
        placeholder={showLabel ? undefined : "今天我们要创作什么"}
        disabled={disabled}
        style={{ scrollbarWidth: "none" }}
        className={`max-h-[140px] w-full resize-none border-none bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground focus:outline-none [&::-webkit-scrollbar]:hidden ${isVideo ? "min-h-[44px] leading-[22px]" : "min-h-[74px] p-1 leading-[18px]"}`}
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
  references: ReactNode;
  textInputs?: readonly ComposerTextInput[];
  notice?: ReactNode;
  children: ReactNode;
}) {
  const isVideo = kind === "video";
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
      data-generator-composer={kind}
      style={{
        position: "fixed",
        left: position.x,
        top: position.y,
        transform: "translateX(-50%)",
      }}
      className={`nodrag nowheel z-[100] max-h-[calc(100vh-24px)] max-w-[calc(100vw-24px)] border border-border bg-card/95 shadow-card backdrop-blur-lg ${isVideo ? "w-[520px] overflow-visible rounded-[24px]" : "w-[450px] overflow-y-auto rounded-xl p-2"}`}
      onKeyDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      {references &&
        (isVideo ? (
          references
        ) : (
          <div className="mb-1 flex gap-2 overflow-x-auto px-1 py-1">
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
            disabled={loading || !input.change || !!input.disabled}
            isVideo={isVideo}
            showLabel={index > 0 || input.label !== "提示词"}
            additional={index > 0}
            onEnter={
              textInputs
                ? undefined
                : () => {
                    if (!uploading) onGenerate?.();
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

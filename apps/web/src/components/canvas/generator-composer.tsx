"use client";

import { type ReactNode, type RefObject, useEffect, useRef } from "react";

export function GeneratorComposer({
  kind = "image",
  position,
  viewportBounds,
  panelRef: suppliedPanelRef,
  textareaRef: suppliedTextareaRef,
  prompt,
  onPromptChange,
  onGenerate,
  loading,
  uploading = false,
  references,
  notice,
  children,
}: {
  kind?: "image" | "video";
  position: { x: number; y: number };
  viewportBounds?:
    | { left: number; top: number; right: number; bottom: number }
    | undefined;
  panelRef?: RefObject<HTMLDivElement | null>;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  prompt: string;
  onPromptChange: (value: string) => void;
  onGenerate: () => void;
  loading: boolean;
  uploading?: boolean;
  references: ReactNode;
  notice?: ReactNode;
  children: ReactNode;
}) {
  const localPanelRef = useRef<HTMLDivElement>(null);
  const localTextareaRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = suppliedPanelRef ?? localPanelRef;
  const textareaRef = suppliedTextareaRef ?? localTextareaRef;
  const isVideo = kind === "video";

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = prompt
      ? `${Math.min(textarea.scrollHeight, 140)}px`
      : "44px";
  }, [prompt, textareaRef]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const place = () => {
      const bounds = viewportBounds ?? {
        left: 0,
        top: 0,
        right: window.innerWidth,
        bottom: window.innerHeight,
      };
      panel.style.maxWidth = `${Math.max(0, bounds.right - bounds.left - 24)}px`;
      const { width, height } = panel.getBoundingClientRect();
      panel.style.left = `${Math.max(bounds.left + width / 2 + 12, Math.min(position.x, bounds.right - width / 2 - 12))}px`;
      panel.style.top = `${Math.max(bounds.top + 12, Math.min(position.y, bounds.bottom - height - 12))}px`;
    };
    place();
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(place);
    observer?.observe(panel);
    window.addEventListener("resize", place);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [position.x, position.y, panelRef, viewportBounds]);

  return (
    <div
      ref={panelRef}
      data-generator-composer={kind}
      style={{
        left: position.x,
        top: position.y,
        transform: "translateX(-50%)",
      }}
      className={`nodrag nowheel fixed z-[100] max-h-[calc(100vh-24px)] max-w-[calc(100vw-24px)] border-border bg-card/95 shadow-card backdrop-blur-lg ${isVideo ? "w-[520px] overflow-visible rounded-[24px] border" : "w-[450px] overflow-y-auto rounded-xl border-[0.5px] p-2"}`}
      onKeyDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      {references}
      <div className={isVideo ? "px-4 py-3" : undefined}>
        <textarea
          ref={textareaRef}
          aria-label="提示词"
          value={prompt}
          onChange={(event) => onPromptChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              if (!uploading) onGenerate();
            }
          }}
          placeholder="今天我们要创作什么"
          disabled={loading}
          style={{ scrollbarWidth: "none" }}
          className={`max-h-[140px] w-full resize-none border-none bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground focus:outline-none [&::-webkit-scrollbar]:hidden ${isVideo ? "min-h-[44px] leading-[22px]" : "min-h-[74px] p-1 leading-[18px]"}`}
        />
      </div>
      {notice}
      {children}
    </div>
  );
}

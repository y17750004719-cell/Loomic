"use client";

import { type ReactNode, useEffect, useRef } from "react";

export function GeneratorComposer({
  kind = "image",
  position,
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
  prompt: string;
  onPromptChange: (value: string) => void;
  onGenerate: () => void;
  loading: boolean;
  uploading?: boolean;
  references: ReactNode;
  notice?: ReactNode;
  children: ReactNode;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isVideo = kind === "video";

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = prompt
      ? `${Math.min(textarea.scrollHeight, 140)}px`
      : "44px";
  }, [prompt]);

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

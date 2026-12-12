import { useToast } from "@/components/toast";
import { Check, Copy, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const control =
  "inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

export function TextSelectionToolbar({
  x,
  top,
  text,
  onEdit,
  onClear,
}: {
  x: number;
  top: number;
  text: string;
  onEdit: () => void;
  onClear: () => void;
}) {
  const toast = useToast(true)?.toast;
  const [copied, setCopied] = useState(false);
  const resetCopy = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(resetCopy.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.clearTimeout(resetCopy.current);
      resetCopy.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast?.("无法复制文本。", "error");
    }
  }

  return (
    <div
      role="toolbar"
      aria-label="文本工具"
      className="nodrag nopan nowheel nokey pointer-events-auto absolute flex h-[42px] w-max items-center gap-1 rounded-xl border border-border bg-card/95 px-1 shadow-card backdrop-blur-lg"
      style={{ left: x, top, transform: "translate(-50%, calc(-100% - 8px))" }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (
          !(event.metaKey || event.ctrlKey) ||
          event.key.toLowerCase() !== "z"
        )
          event.stopPropagation();
      }}
      onWheel={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className={control}
        disabled={!text}
        aria-label={copied ? "已复制" : "复制全文"}
        title={copied ? "已复制" : "复制全文"}
        onClick={() => void copy()}
      >
        {copied ? <Check size={16} /> : <Copy size={16} />}
      </button>
      <button
        type="button"
        className={control}
        aria-label="编辑文本"
        title="编辑文本"
        onClick={onEdit}
      >
        <Pencil size={16} />
      </button>
      <button
        type="button"
        className={control}
        disabled={!text}
        aria-label="清空文本"
        title="清空文本"
        onClick={onClear}
      >
        <Trash2 size={16} />
      </button>
    </div>
  );
}

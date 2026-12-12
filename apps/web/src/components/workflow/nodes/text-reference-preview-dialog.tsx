import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { useToast } from "@/components/toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useEffect, useRef, useState } from "react";
import type { OrderedTextReference } from "../utils/reference-order";

export function TextReferencePreviewDialog({
  reference,
  onClose,
}: {
  reference: OrderedTextReference;
  onClose: () => void;
}) {
  const toast = useToast(true)?.toast;
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const copyScope = useRef<{ text: string; signal: AbortSignal } | null>(null);
  const resetCopy = useRef<number | undefined>(undefined);
  useEffect(() => {
    setCopiedText(null);
    // A clipboard write may settle after its text or dialog is gone.
    const scope = new AbortController();
    copyScope.current = { text: reference.text, signal: scope.signal };
    return () => {
      scope.abort();
      window.clearTimeout(resetCopy.current);
    };
  }, [reference.text]);

  async function copy() {
    const scope = copyScope.current;
    if (!scope) return;
    try {
      await navigator.clipboard.writeText(scope.text);
      if (scope.signal.aborted) return;
      setCopiedText(scope.text);
      window.clearTimeout(resetCopy.current);
      resetCopy.current = window.setTimeout(() => setCopiedText(null), 1500);
    } catch {
      if (!scope.signal.aborted) toast?.("无法复制文本。", "error");
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="nodrag nopan nowheel nokey gap-3 sm:max-w-xl"
        onKeyDown={(event) => {
          if (event.key !== "Escape") event.stopPropagation();
        }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <DialogTitle className="pr-9 [overflow-wrap:anywhere]">
          {reference.label}
        </DialogTitle>
        <DialogDescription>
          {reference.text.length.toLocaleString()} 字符
        </DialogDescription>
        <div className="max-h-[60dvh] overflow-auto rounded-lg bg-muted/40 px-4 py-3">
          {reference.text.trim() ? (
            <MarkdownRenderer variant="canvas" text={reference.text} />
          ) : (
            <p className="text-muted-foreground">上游文本为空。</p>
          )}
        </div>
        <button
          type="button"
          className="justify-self-start rounded-md px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-40"
          disabled={!reference.text}
          onClick={() => void copy()}
        >
          {copiedText === reference.text ? "已复制" : "复制全文"}
        </button>
      </DialogContent>
    </Dialog>
  );
}

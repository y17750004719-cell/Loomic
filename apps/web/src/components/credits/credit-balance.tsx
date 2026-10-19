"use client";

import { ExternalLink, Zap } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useCredits } from "@/hooks/use-credits";

export function CreditBalance({ compact = true }: { compact?: boolean }) {
  const { balance, loading } = useCredits();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDialogElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({});

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.min(288, window.innerWidth - 32);
    setStyle({
      position: "fixed",
      width,
      left: Math.max(
        16,
        Math.min(
          compact ? rect.right + 12 : rect.right - width,
          window.innerWidth - width - 16,
        ),
      ),
      ...(compact
        ? { bottom: window.innerHeight - rect.bottom }
        : { top: rect.bottom + 8 }),
      zIndex: 9999,
    });
  }, [open, compact]);

  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (
        !triggerRef.current?.contains(event.target as Node) &&
        !popoverRef.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const balanceText = balance?.toLocaleString(undefined, {
    maximumFractionDigits: 8,
  });
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="change2pro 余额"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        title={balanceText ?? "余额暂不可用"}
        className={
          compact
            ? "flex h-9 w-9 flex-col items-center justify-center gap-0.5 rounded-full text-muted-foreground hover:bg-muted"
            : "flex h-8 items-center gap-1.5 rounded-lg bg-muted px-3 text-xs font-medium tabular-nums hover:bg-accent"
        }
      >
        <Zap className={compact ? "h-4 w-4" : "h-3 w-3"} />
        <span
          className={
            compact ? "text-[9px] leading-none tabular-nums" : undefined
          }
        >
          {loading
            ? "..."
            : compact && balance !== null
              ? balance.toLocaleString(undefined, {
                  notation: "compact",
                  maximumFractionDigits: 1,
                })
              : (balanceText ?? "--")}
        </span>
      </button>
      {open &&
        createPortal(
          <dialog
            open
            ref={popoverRef}
            style={{ ...style, margin: 0 }}
            aria-label="change2pro 余额详情"
            className="rounded-lg border border-border bg-popover p-4 text-popover-foreground shadow-lg"
          >
            <p className="mb-3 text-xs font-medium">change2pro</p>
            <div className="mb-3 flex items-center gap-2">
              <Zap className="h-5 w-5 shrink-0 text-muted-foreground" />
              <span className="break-all text-2xl font-semibold tabular-nums">
                {balanceText ?? "暂不可用"}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                余额
              </span>
            </div>
            <a
              href="https://change2pro.com"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between border-t border-border pt-3 text-sm text-muted-foreground hover:text-foreground"
            >
              前往 change2pro 充值 <ExternalLink className="h-4 w-4" />
            </a>
          </dialog>,
          document.body,
        )}
    </>
  );
}

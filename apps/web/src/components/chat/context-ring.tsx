"use client";

import type { ContextStatus } from "@loomic/shared";

export function ContextRing({
  status,
}: { status?: ContextStatus | undefined }) {
  if (!status) return null;
  const percent = status.capacity
    ? Math.round((status.tokens / status.capacity) * 100)
    : undefined;
  const label = `预计下次上下文：约 ${status.tokens.toLocaleString()} tokens${percent === undefined ? "；模型容量未知" : ` / ${status.capacity?.toLocaleString()}（${percent}%）`}。${status.source === "provider-based" ? "依据最近一次供应商输入量和后续内容变化估算" : "本地估算"}。`;
  const color =
    percent === undefined
      ? "text-muted-foreground"
      : percent < 60
        ? "text-emerald-600 dark:text-emerald-400"
        : percent < 80
          ? "text-amber-600 dark:text-amber-400"
          : "text-destructive";
  return (
    <details className="relative shrink-0">
      <summary
        className={`inline-flex h-8 cursor-pointer list-none items-center gap-1 rounded-md px-1 text-[11px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden ${color}`}
        title={label}
        aria-label={label}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 20 20"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="10"
            cy="10"
            r="7"
            stroke="currentColor"
            strokeWidth="2"
            opacity="0.2"
          />
          {percent !== undefined && (
            <circle
              cx="10"
              cy="10"
              r="7"
              stroke="currentColor"
              strokeWidth="2"
              pathLength="100"
              strokeDasharray={`${Math.min(100, Math.max(0, percent))} 100`}
              transform="rotate(-90 10 10)"
            />
          )}
        </svg>
        <span>
          ~
          {status.tokens >= 1000
            ? `${(status.tokens / 1000).toFixed(1)}K`
            : status.tokens}
        </span>
      </summary>
      <p className="absolute bottom-full right-0 z-20 mb-2 w-60 rounded-md border bg-popover p-3 text-xs leading-5 text-popover-foreground shadow-md">
        {label}
      </p>
    </details>
  );
}

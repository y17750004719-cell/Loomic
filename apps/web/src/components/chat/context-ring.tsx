"use client";

import { Popover } from "@base-ui/react/popover";
import type { ContextStatus } from "@loomic/shared";
import { X } from "lucide-react";

export function ContextRing({
  status,
}: { status?: ContextStatus | undefined }) {
  const ratio = status?.capacity
    ? (status.tokens / status.capacity) * 100
    : undefined;
  const percent = ratio === undefined ? undefined : Math.round(ratio);
  const tokens = status?.tokens.toLocaleString("en-US");
  const label = status
    ? `上下文用量：约 ${tokens} tokens${percent === undefined ? "；模型容量未知" : `，${percent}% 已用`}`
    : "上下文用量：暂无统计";
  const color =
    ratio === undefined
      ? "text-muted-foreground"
      : ratio < 60
        ? "text-emerald-600 dark:text-emerald-400"
        : ratio < 80
          ? "text-amber-600 dark:text-amber-400"
          : "text-destructive";
  return (
    <Popover.Root key={status?.route ?? "unmeasured"}>
      <Popover.Trigger
        type="button"
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${color}`}
        title={label}
        aria-label={label}
      >
        <svg
          width="20"
          height="20"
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
            opacity="0.3"
          />
          {ratio !== undefined ? (
            <circle
              cx="10"
              cy="10"
              r="7"
              stroke="currentColor"
              strokeWidth="2"
              pathLength="100"
              strokeDasharray={`${Math.min(100, Math.max(0, ratio))} 100`}
              transform="rotate(-90 10 10)"
            />
          ) : (
            <circle cx="10" cy="10" r="1" fill="currentColor" />
          )}
        </svg>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="end"
          sideOffset={8}
          className="z-[110]"
        >
          <Popover.Popup className="w-64 max-w-[calc(100vw-24px)] rounded-xl border border-border bg-popover p-3 text-xs text-popover-foreground shadow-card outline-none">
            <div className="mb-3 flex items-center justify-between gap-2">
              <Popover.Title className="font-medium">上下文用量</Popover.Title>
              <Popover.Close
                aria-label="关闭上下文用量"
                className="rounded p-1 text-muted-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </Popover.Close>
            </div>
            {status ? (
              <>
                <div className="mb-3 flex items-baseline justify-between gap-2 tabular-nums">
                  <span className="font-medium">约 {tokens} tokens</span>
                  <span className={color}>
                    {percent === undefined ? "容量未知" : `${percent}% 已用`}
                  </span>
                </div>
                <dl className="space-y-2">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">模型容量</dt>
                    <dd className="tabular-nums">
                      {status.capacity?.toLocaleString("en-US") ?? "未知"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">数据来源</dt>
                    <dd>
                      {status.source === "provider-based"
                        ? "实测校正的估算"
                        : "本地估算"}
                    </dd>
                  </div>
                </dl>
                {status.lastProviderUsage && (
                  <div className="mt-3 border-t border-border pt-3">
                    <p className="mb-2 text-muted-foreground">
                      上次请求 · 供应商统计
                    </p>
                    <p className="flex justify-between gap-2 tabular-nums">
                      <span>
                        输入{" "}
                        {status.lastProviderUsage.inputTokens.toLocaleString(
                          "en-US",
                        )}
                      </span>
                      <span>
                        输出{" "}
                        {status.lastProviderUsage.outputTokens.toLocaleString(
                          "en-US",
                        )}
                      </span>
                    </p>
                  </div>
                )}
              </>
            ) : (
              <p className="mb-2 font-medium">暂无统计</p>
            )}
            <Popover.Description className="mt-3 text-[11px] leading-5 text-muted-foreground">
              {status
                ? `预计下次请求的上下文用量，不含当前草稿。${status.capacity ? "接近上限时会自动整理历史内容。" : "模型容量未知，仅展示用量估算。"}`
                : "发送消息后自动更新。旧对话会在下次请求时重新统计。"}
            </Popover.Description>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

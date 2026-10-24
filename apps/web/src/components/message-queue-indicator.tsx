"use client";

import { FileText } from "lucide-react";

type MessageQueueIndicatorProps = {
  queueLength: number;
  onViewQueue: () => void;
  expanded?: boolean;
};

export function MessageQueueIndicator({
  queueLength,
  onViewQueue,
  expanded = false,
}: MessageQueueIndicatorProps) {
  if (queueLength === 0) return null;

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground">
      <FileText aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span aria-live="polite">
        {queueLength} message{queueLength === 1 ? "" : "s"} queued
      </span>
      <button
        type="button"
        onClick={onViewQueue}
        aria-expanded={expanded}
        className="ml-auto rounded px-1 py-1 text-foreground underline underline-offset-2 hover:text-muted-foreground focus-visible:outline focus-visible:outline-2"
      >
        View Queue
      </button>
    </div>
  );
}

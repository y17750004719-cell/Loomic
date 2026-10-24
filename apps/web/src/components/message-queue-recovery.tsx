"use client";

export type QueueRecovery = {
  paused: boolean;
  retry: () => void;
  skip: () => void;
  clear: () => void;
};

export function MessageQueueRecovery({
  recovery,
  busy,
}: { recovery: QueueRecovery; busy: boolean }) {
  if (!recovery.paused) return null;
  return (
    <div
      role="alert"
      className="mx-2 mb-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs"
    >
      <p className="text-destructive">Message failed. Queue paused.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={recovery.retry}
          className="rounded border border-border px-2 py-1 hover:bg-muted disabled:opacity-40"
        >
          Retry
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={recovery.skip}
          className="rounded border border-border px-2 py-1 hover:bg-muted disabled:opacity-40"
        >
          Skip
        </button>
        <button
          type="button"
          onClick={recovery.clear}
          className="rounded px-2 py-1 text-muted-foreground hover:text-foreground"
        >
          Clear Queue
        </button>
      </div>
    </div>
  );
}

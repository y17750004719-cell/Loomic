"use client";

import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

export type ConfirmOptions = {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

export function keepTabInDialog(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "Tab" || event.defaultPrevented) return;
  const dialog = event.currentTarget;
  const controls = Array.from(
    dialog.querySelectorAll<HTMLElement>(
      "button, input, select, textarea, a[href], summary, [tabindex]",
    ),
  ).filter((control) => {
    const closedDetails = control.closest("details:not([open])");
    return (
      !control.matches(":disabled") &&
      (control.tabIndex >= 0 || control.matches("summary")) &&
      (!closedDetails || closedDetails.firstElementChild === control) &&
      !control.closest("[hidden], [inert]")
    );
  });
  const first = controls[0];
  const last = controls.at(-1);
  const boundary = event.shiftKey ? first : last;
  if (!first || event.target === boundary || event.target === dialog) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}

export function useFallbackConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const pending = useRef<((confirmed: boolean) => void) | null>(null);
  const resolve = useCallback((confirmed: boolean) => {
    const settle = pending.current;
    if (!settle) return;
    pending.current = null;
    setOptions(null);
    settle(confirmed);
  }, []);
  const confirm = useCallback((next: ConfirmOptions) => {
    pending.current?.(false);
    returnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    return new Promise<boolean>((settle) => {
      pending.current = settle;
      setOptions(next);
    });
  }, []);
  useEffect(
    () => () => {
      const settle = pending.current;
      pending.current = null;
      settle?.(false);
    },
    [],
  );
  useEffect(() => {
    if (!options) return;
    const trigger = returnFocus.current;
    cancelButton.current?.focus();
    return () => {
      if (trigger?.isConnected) trigger.focus();
    };
  }, [options]);
  const dialog = options && (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
      <button
        type="button"
        aria-label="取消确认"
        tabIndex={-1}
        className="absolute inset-0 h-full w-full cursor-default bg-transparent"
        onClick={() => resolve(false)}
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="runninghub-confirm-title"
        aria-describedby={
          options.description ? "runninghub-confirm-description" : undefined
        }
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            resolve(false);
          }
          keepTabInDialog(event);
        }}
        className="relative z-10 w-full max-w-sm space-y-4 rounded-lg border border-border bg-background p-4 text-foreground shadow-xl"
      >
        <div className="space-y-2">
          <h2
            id="runninghub-confirm-title"
            className="break-words text-base font-semibold"
          >
            {options.title}
          </h2>
          {options.description && (
            <p
              id="runninghub-confirm-description"
              className="break-words text-sm text-muted-foreground"
            >
              {options.description}
            </p>
          )}
        </div>
        <div className="-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-lg border-t border-border bg-muted/50 p-4 sm:flex-row sm:justify-end">
          <button
            ref={cancelButton}
            type="button"
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
            onClick={() => resolve(false)}
          >
            {options.cancelLabel ?? "取消"}
          </button>
          <button
            type="button"
            className={`rounded-md px-3 py-1.5 text-sm ${options.destructive ? "text-destructive hover:bg-destructive/10" : "bg-primary text-primary-foreground"}`}
            onClick={() => resolve(true)}
          >
            {options.confirmLabel ?? "确认"}
          </button>
        </div>
      </div>
    </div>
  );
  return { confirm, dialog };
}

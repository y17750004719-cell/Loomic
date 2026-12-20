import { cn } from "@/lib/utils";
import type * as React from "react";
export function SettingsHeader({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "w-full shrink-0 border-b border-border/70 px-6 lg:px-8",
        className,
      )}
    >
      <div className="mx-auto flex min-h-14 w-full max-w-5xl items-center justify-between gap-4 py-2 pr-14 min-[1440px]:pr-0">
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold tracking-tight">
            {title}
          </h1>
          {description && (
            <p className="text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        {action && (
          <div className="flex shrink-0 items-center gap-2">{action}</div>
        )}
      </div>
    </header>
  );
}
export function SettingsCard({
  title,
  description,
  headerAction,
  children,
  className,
}: {
  title?: string;
  description?: string;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-xl border border-border/80 bg-card shadow-subtle",
        className,
      )}
    >
      {(title || description || headerAction) && (
        <div className="flex items-start justify-between gap-4 border-b border-border/70 px-5 py-4">
          <div>
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {description && (
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {description}
              </p>
            )}
          </div>
          {headerAction}
        </div>
      )}
      {children}
    </section>
  );
}
export function SettingsRow({
  title,
  description,
  children,
  align = "center",
  className,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  align?: "start" | "center";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3 px-5 py-4 sm:flex-row sm:justify-between sm:gap-6",
        align === "start" ? "sm:items-start" : "sm:items-center",
        className,
      )}
    >
      <div className="min-w-0">
        <h3 className="text-sm font-medium">{title}</h3>
        {description && (
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
export function SettingsBadge({
  children,
  variant = "neutral",
}: {
  children: React.ReactNode;
  variant?: "neutral" | "success" | "warning" | "danger" | "mono";
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium",
        {
          neutral: "bg-muted text-muted-foreground",
          success: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
          warning: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
          danger: "bg-destructive/10 text-destructive",
          mono: "rounded-md bg-muted font-mono text-muted-foreground",
        }[variant],
      )}
    >
      {children}
    </span>
  );
}

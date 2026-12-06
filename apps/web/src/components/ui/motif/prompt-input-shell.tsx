import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

export function PromptInputShell({
  className,
  ...props
}: ComponentProps<"div">) {
  return <div className={cn("flex min-w-0 flex-col", className)} {...props} />;
}

export function PromptInputHeader({
  children,
  className,
  ...props
}: ComponentProps<"div">) {
  return children ? (
    <div className={cn("min-w-0", className)} {...props}>
      {children}
    </div>
  ) : null;
}

export function PromptInputFooter({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center justify-between gap-2",
        className,
      )}
      {...props}
    />
  );
}

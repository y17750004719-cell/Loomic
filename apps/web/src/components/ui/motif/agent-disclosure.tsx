"use client";

import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

export function AgentDisclosure({
  open,
  children,
  className,
  ...props
}: ComponentProps<"div"> & { open: boolean }) {
  return (
    <div
      {...props}
      inert={!open}
      aria-hidden={!open}
      className={cn(
        "grid transition-[grid-template-rows] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
        open
          ? "grid-rows-[1fr] duration-[220ms]"
          : "grid-rows-[0fr] duration-[140ms]",
        className,
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

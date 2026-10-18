"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function CanvasPopover({
  open,
  triggerRef,
  onClose,
  children,
  className,
}: {
  open: boolean;
  triggerRef: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<React.CSSProperties>({ opacity: 0 });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      )
        return;
      onClose();
    };
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open, onClose, triggerRef]);

  useEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPosition({
      position: "fixed",
      left: rect.left,
      bottom: window.innerHeight - rect.top + 8,
      opacity: 1,
      zIndex: 50,
    });
  }, [open, triggerRef]);

  if (!open) return null;
  return createPortal(
    <div
      ref={containerRef}
      style={position}
      className={`rounded-lg border border-border bg-card shadow-float animate-in fade-in slide-in-from-bottom-2 duration-150 ${className ?? "p-2"}`}
      onKeyDown={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}

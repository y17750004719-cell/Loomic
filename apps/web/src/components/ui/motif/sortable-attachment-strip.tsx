"use client";

import { cn } from "@/lib/utils";
import {
  type ComponentProps,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { Attachment } from "./attachment";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion";

export type SortableAttachment = ComponentProps<typeof Attachment> & {
  id: string;
};
type Drag = {
  pointerId: number;
  from: number;
  to: number;
  x: number;
  y: number;
};

export function SortableAttachmentStrip({
  items,
  onReorder,
  className,
  label = "图片附件",
  highlighted,
}: {
  items: readonly SortableAttachment[];
  onReorder?: ((from: number, to: number) => void) | undefined;
  highlighted?: { id: string; revision: number } | undefined;
  className?: string;
  label?: string;
}) {
  const drag = useRef<Drag | null>(null);
  const strip = useRef<HTMLUListElement>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<{ from: number; to: number } | null>(
    null,
  );
  const [announcement, setAnnouncement] = useState("");
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    if (!highlighted) return;
    const item = Array.from(strip.current?.children ?? []).find(
      (element) =>
        element.getAttribute("data-attachment-id") === highlighted.id,
    );
    item?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    if (!reduced)
      item?.animate?.(
        [
          { boxShadow: "0 0 0 2px var(--ring)" },
          { boxShadow: "0 0 0 2px transparent" },
        ],
        { duration: 420 },
      );
  }, [highlighted, reduced]);

  function reorder(from: number, to: number) {
    if (
      from === to ||
      from < 0 ||
      from >= items.length ||
      to < 0 ||
      to >= items.length
    )
      return;
    if (!onReorder) return;
    onReorder(from, to);
    setAnnouncement(
      `${items[from]?.name}已移到第 ${to + 1} 项，共 ${items.length} 项`,
    );
  }

  function move(event: PointerEvent<HTMLLIElement>) {
    const active = drag.current;
    const list = strip.current;
    if (!active || !list || active.pointerId !== event.pointerId) return;
    if (
      !suppressClick.current &&
      Math.hypot(event.clientX - active.x, event.clientY - active.y) < 5
    )
      return;
    suppressClick.current = true;
    const bounds = list.getBoundingClientRect();
    if (event.clientX > bounds.right - 20) list.scrollLeft += 12;
    else if (event.clientX < bounds.left + 20) list.scrollLeft -= 12;

    let closestDistance = Number.POSITIVE_INFINITY;
    for (const [index, element] of Array.from(list.children).entries()) {
      const { left, width } = element.getBoundingClientRect();
      const distance = Math.abs(event.clientX - left - width / 2);
      if (distance < closestDistance) {
        closestDistance = distance;
        active.to = index;
      }
    }
    setPreview({ from: active.from, to: active.to });
  }

  if (!items.length) return null;
  return (
    <div className={cn("nodrag nopan nowheel min-w-0", className)}>
      {/* The strip owns pointer and mouse events to keep the canvas stationary. */}
      <ul
        ref={strip}
        aria-label={label}
        className="nodrag nopan nowheel flex min-w-0 items-center gap-1.5 overflow-x-auto p-0.5"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClickCapture={(event) => {
          if (!suppressClick.current || event.detail === 0) return;
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {items.map(({ id, ...item }, index) => (
          <li
            key={id}
            data-attachment-id={id}
            className={cn(
              "nodrag nopan nowheel relative shrink-0 touch-none select-none",
              onReorder &&
                items.length > 1 &&
                "cursor-grab active:cursor-grabbing",
              preview?.from === index && "z-10 opacity-55",
            )}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => {
              event.stopPropagation();
              if (drag.current || event.button !== 0) return;
              suppressClick.current = false;
              const target = event.target;
              if (
                !onReorder ||
                items.length < 2 ||
                (target instanceof Element &&
                  target.closest("[data-attachment-action]"))
              )
                return;
              drag.current = {
                pointerId: event.pointerId,
                from: index,
                to: index,
                x: event.clientX,
                y: event.clientY,
              };
              // Capture on the actual press target so a tap still clicks the preview.
              if (target instanceof Element)
                target.setPointerCapture?.(event.pointerId);
            }}
            onPointerMove={move}
            onPointerUp={(event) => {
              const active = drag.current;
              if (!active || active.pointerId !== event.pointerId) return;
              move(event);
              drag.current = null;
              setPreview(null);
              if (suppressClick.current) reorder(active.from, active.to);
            }}
            onPointerCancel={() => {
              drag.current = null;
              setPreview(null);
            }}
            onLostPointerCapture={() => {
              drag.current = null;
              setPreview(null);
            }}
            onKeyDown={(event) => {
              if (
                !event.altKey ||
                (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              reorder(index, index + (event.key === "ArrowRight" ? 1 : -1));
            }}
          >
            <Attachment {...item} />
            {preview?.to === index && preview.from !== index && (
              <span
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute inset-y-0 w-0.5 rounded-full bg-foreground",
                  preview.from < index ? "-right-1" : "-left-1",
                )}
              />
            )}
          </li>
        ))}
      </ul>
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
}

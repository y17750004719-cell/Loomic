"use client";

import {
  type KeyboardEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

export type CanvasNodeMenuItem = {
  id: string;
  label: string;
  icon?: ReactNode;
  iconSrc?: string | undefined;
  onSelect: () => void;
};

type Point = { x: number; y: number };

export function CanvasNodeMenu({
  items,
  position,
  rightInset,
  onClose,
}: {
  items: CanvasNodeMenuItem[];
  position: Point;
  rightInset: number;
  onClose: () => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const id = useId();
  const [placement, setPlacement] = useState(position);
  const [activeIndex, setActiveIndex] = useState(0);
  const index = Math.min(activeIndex, items.length - 1);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const bounds = menu?.parentElement;
    if (!menu || !bounds) return;
    const updatePlacement = () => {
      const { width, height } = menu.getBoundingClientRect();
      const available = bounds.getBoundingClientRect();
      const x = Math.max(0, Math.min(position.x, available.width - width));
      const y = Math.max(0, Math.min(position.y, available.height - height));
      setPlacement((current) =>
        current.x === x && current.y === y ? current : { x, y },
      );
    };
    updatePlacement();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updatePlacement);
    observer.observe(bounds);
    observer.observe(menu);
    return () => observer.disconnect();
  }, [position]);

  useLayoutEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    menuRef.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    const dismissOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menuRef.current?.contains(event.target)
      )
        onClose();
    };
    window.addEventListener("pointerdown", dismissOutside, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", dismissOutside, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    let next = index;
    switch (event.key) {
      case "ArrowDown":
        if (items.length) next = (index + 1) % items.length;
        break;
      case "ArrowUp":
        if (items.length) next = (index + items.length - 1) % items.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = items.length - 1;
        break;
      case "Enter":
      case " ":
        items[index]?.onSelect();
        break;
      case "Escape":
        onClose();
        previousFocus.current?.focus({ preventScroll: true });
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next !== index) {
      setActiveIndex(next);
      document
        .getElementById(`${id}-${next}`)
        ?.scrollIntoView?.({ block: "nearest" });
    }
  }

  return (
    <div
      className="pointer-events-none absolute inset-y-0 left-0 z-40 overflow-hidden"
      style={{ right: rightInset }}
    >
      <div
        ref={menuRef}
        role="menu"
        data-canvas-node-menu
        aria-labelledby={`${id}-label`}
        aria-activedescendant={index >= 0 ? `${id}-${index}` : undefined}
        tabIndex={-1}
        className="nodrag nopan nowheel nokey pointer-events-auto absolute max-h-full w-max min-w-[min(188px,100%)] max-w-[min(240px,100%)] overflow-y-auto rounded-2xl border border-border bg-popover/95 p-1.5 text-popover-foreground shadow-card outline-none backdrop-blur-lg"
        style={{ left: placement.x, top: placement.y }}
        onPointerDown={(event) => event.stopPropagation()}
        onWheel={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div
          id={`${id}-label`}
          className="px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground"
        >
          添加节点
        </div>
        {items.map((item, itemIndex) => (
          <button
            id={`${id}-${itemIndex}`}
            key={item.id}
            type="button"
            role="menuitem"
            tabIndex={-1}
            onPointerMove={() => setActiveIndex(itemIndex)}
            onClick={item.onSelect}
            className={`flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-sm outline-none hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:text-foreground${itemIndex === index ? " bg-muted text-foreground" : ""}`}
          >
            <span
              className="flex size-4 shrink-0 items-center"
              aria-hidden="true"
            >
              {item.iconSrc ? (
                <img
                  src={item.iconSrc}
                  alt=""
                  className="size-4"
                  draggable={false}
                />
              ) : (
                item.icon
              )}
            </span>
            <span className="truncate">{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

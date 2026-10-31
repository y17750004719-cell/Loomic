"use client";

import { getElementConnectionError } from "@loomic/shared";
import type { ElementConnection } from "@loomic/shared";
import {
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  ExcalidrawApi,
  ExcalidrawAppState,
  ExcalidrawElement,
} from "../../lib/excalidraw-types";
import { Button } from "../ui/button";

export function CanvasRefImagePicker({
  elements,
  connections,
  appState,
  targetId,
  onSelect,
  onCancel,
  canvasRef,
  excalidrawApi,
}: {
  elements: readonly ExcalidrawElement[];
  connections: readonly ElementConnection[];
  appState: Pick<ExcalidrawAppState, "scrollX" | "scrollY" | "zoom">;
  targetId: string;
  onSelect: (elementId: string) => string | null;
  onCancel: () => void;
  canvasRef?: RefObject<HTMLDivElement | null>;
  excalidrawApi?: Pick<ExcalidrawApi, "getAppState">;
}) {
  const instructionsId = useId();
  const pickerRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef(false);
  const spacePressedRef = useRef(false);
  const pointerRef = useRef<{
    x: number;
    y: number;
    id: number;
    moved: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const selectImage = useCallback(
    (elementId: string) => {
      if (selectedRef.current) return;
      selectedRef.current = true;
      const error = onSelect(elementId);
      if (error) {
        selectedRef.current = false;
        setError(error);
      }
    },
    [onSelect],
  );
  const images = useMemo(
    () =>
      elements.filter(
        (element) =>
          element.type === "image" &&
          element.customData?.type !== "image-generator" &&
          !element.isDeleted &&
          !element.locked &&
          !getElementConnectionError(
            {
              id: instructionsId,
              fromElementId: element.id,
              toElementId: targetId,
              dataType: "image",
            },
            elements,
            connections,
          ),
      ),
    [elements, targetId, connections, instructionsId],
  );
  const index = Math.min(activeIndex, images.length - 1);
  const activeImage = images[index];
  // One SVG path keeps large canvases from mounting a control for every image.
  const outlines = images
    .map((element) => {
      const zoom = appState.zoom.value;
      const cx = (element.x + element.width / 2 + appState.scrollX) * zoom;
      const cy = (element.y + element.height / 2 + appState.scrollY) * zoom;
      const angle = typeof element.angle === "number" ? element.angle : 0;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const w = (element.width * zoom) / 2;
      const h = (element.height * zoom) / 2;
      const corners = [
        [-w, -h],
        [w, -h],
        [w, h],
        [-w, h],
      ] as const;
      return `M ${corners
        .map(([x, y]) => `${cx + x * cos - y * sin} ${cy + x * sin + y * cos}`)
        .join(" L ")} Z`;
    })
    .join(" ");

  useEffect(() => {
    const previousFocus = document.activeElement;
    const canvas =
      canvasRef?.current?.querySelector<HTMLElement>(".excalidraw");
    if (canvas) canvas.focus();
    else
      pickerRef.current
        ?.querySelector<SVGElement | HTMLButtonElement>(
          '[role="button"], button',
        )
        ?.focus();
    const keyDown = (event: KeyboardEvent) => {
      if (
        event.code === "Space" &&
        !(
          event.target instanceof Element &&
          event.target.closest('input, textarea, [contenteditable="true"]')
        )
      )
        spacePressedRef.current = true;
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onCancel();
    };
    const keyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") spacePressedRef.current = false;
    };
    const blur = () => {
      spacePressedRef.current = false;
      pointerRef.current = null;
    };
    document.addEventListener("keydown", keyDown, true);
    document.addEventListener("keyup", keyUp, true);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("keydown", keyDown, true);
      document.removeEventListener("keyup", keyUp, true);
      window.removeEventListener("blur", blur);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
        previousFocus.focus();
    };
  }, [onCancel, canvasRef]);

  useEffect(() => {
    const container = canvasRef?.current;
    if (!container) return;
    const onCanvas = (event: Event) =>
      event.target instanceof Element && !!event.target.closest("canvas");
    const pointerDown = (event: PointerEvent) => {
      pointerRef.current =
        event.button === 0 &&
        onCanvas(event) &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !spacePressedRef.current &&
        excalidrawApi?.getAppState().activeTool.type !== "hand"
          ? {
              x: event.clientX,
              y: event.clientY,
              id: event.pointerId,
              moved: false,
            }
          : null;
    };
    const pointerMove = (event: PointerEvent) => {
      const start = pointerRef.current;
      if (
        start &&
        start.id === event.pointerId &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4
      )
        start.moved = true;
    };
    const click = (event: MouseEvent) => {
      const start = pointerRef.current;
      pointerRef.current = null;
      if (
        !start ||
        start.moved ||
        event.button !== 0 ||
        !onCanvas(event) ||
        Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4
      )
        return;
      const bounds = container.getBoundingClientRect();
      const x =
        (event.clientX - bounds.left) / appState.zoom.value - appState.scrollX;
      const y =
        (event.clientY - bounds.top) / appState.zoom.value - appState.scrollY;
      for (let i = images.length - 1; i >= 0; i--) {
        const image = images[i];
        if (!image) continue;
        const angle = typeof image.angle === "number" ? image.angle : 0;
        const dx = x - image.x - image.width / 2;
        const dy = y - image.y - image.height / 2;
        if (
          Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) <=
            image.width / 2 &&
          Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle)) <=
            image.height / 2
        ) {
          event.preventDefault();
          event.stopPropagation();
          selectImage(image.id);
          return;
        }
      }
    };
    const cancelPointer = () => {
      pointerRef.current = null;
    };
    container.addEventListener("pointerdown", pointerDown, true);
    container.addEventListener("pointermove", pointerMove, true);
    container.addEventListener("pointercancel", cancelPointer, true);
    container.addEventListener("click", click, true);
    return () => {
      container.removeEventListener("pointerdown", pointerDown, true);
      container.removeEventListener("pointermove", pointerMove, true);
      container.removeEventListener("pointercancel", cancelPointer, true);
      container.removeEventListener("click", click, true);
    };
  }, [canvasRef, excalidrawApi, appState, images, selectImage]);

  return (
    <div
      ref={pickerRef}
      data-canvas-ref-image-picker=""
      className="pointer-events-none absolute inset-0 z-40 overflow-hidden"
    >
      <svg className="absolute inset-0 h-full w-full" aria-label="可选参考图片">
        <title>选择画布中的参考图片</title>
        <path
          d={outlines}
          fill="none"
          className="pointer-events-none stroke-blue-500"
          strokeWidth={2}
          strokeDasharray="8 4"
        />
        {activeImage && (
          <rect
            role="button"
            tabIndex={0}
            aria-label={`选择参考图 ${activeImage.customData?.title ?? activeImage.id}`}
            aria-describedby={instructionsId}
            className="fill-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            x={(activeImage.x + appState.scrollX) * appState.zoom.value}
            y={(activeImage.y + appState.scrollY) * appState.zoom.value}
            width={activeImage.width * appState.zoom.value}
            height={activeImage.height * appState.zoom.value}
            style={{
              transformBox: "fill-box",
              transformOrigin: "center",
              transform: `rotate(${typeof activeImage.angle === "number" ? activeImage.angle : 0}rad)`,
            }}
            onClick={(event) => {
              if (event.detail === 0) selectImage(activeImage.id);
            }}
            onKeyDown={(event) => {
              if (event.key === "Tab") {
                const next = index + (event.shiftKey ? -1 : 1);
                if (next >= 0 && next < images.length) {
                  event.preventDefault();
                  setActiveIndex(next);
                }
                return;
              }
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              selectImage(activeImage.id);
            }}
          />
        )}
      </svg>
      <p id={instructionsId} className="sr-only">
        点击图片或按 Tab 切换、Enter 选择，ESC 退出。
        {!images.length && "没有可连接的图片，请先上传图片或完成图片生成。"}
      </p>
      <div className="pointer-events-auto absolute left-1/2 top-5 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-2xl bg-blue-500 py-1.5 pl-4 pr-1.5 text-white">
        <output className="whitespace-nowrap text-base font-medium">
          图片选择模式
        </output>
        {error && (
          <p
            role="alert"
            className="absolute left-0 top-full mt-2 w-full rounded-lg bg-destructive/10 p-2 text-xs text-destructive"
          >
            {error}
          </p>
        )}
        <Button
          variant="ghost"
          className="h-9 rounded-xl bg-blue-700/70 px-3 text-base text-white hover:bg-blue-700 hover:text-white"
          onClick={onCancel}
        >
          退出
        </Button>
      </div>
    </div>
  );
}

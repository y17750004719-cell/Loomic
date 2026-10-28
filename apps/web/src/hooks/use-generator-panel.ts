import { useEffect, useRef } from "react";

type GeneratorPanelBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function useGeneratorPanel(options: {
  accessToken: string;
  prompt: string;
  elementBounds: GeneratorPanelBounds;
  canvasScrollZoom: { scrollX: number; scrollY: number; zoom: number };
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const accessTokenRef = useRef(options.accessToken);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  accessTokenRef.current = options.accessToken;

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = options.prompt
      ? `${Math.min(textarea.scrollHeight, 140)}px`
      : "44px";
  }, [options.prompt]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const { elementBounds, canvasScrollZoom } = options;
  const screenX =
    (elementBounds.x + elementBounds.width / 2 + canvasScrollZoom.scrollX) *
    canvasScrollZoom.zoom;
  const screenY =
    (elementBounds.y + elementBounds.height + canvasScrollZoom.scrollY) *
      canvasScrollZoom.zoom +
    8;

  return {
    panelRef,
    textareaRef,
    accessTokenRef,
    abortRef,
    mountedRef,
    screenX,
    screenY,
  };
}

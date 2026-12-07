"use client";

import { ChevronDown } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AgentDisclosure } from "./agent-disclosure";
import { LoadingStateClock } from "./loading-state";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion";

const FADE = 28;
const SLACK = 8;

function paintMask(viewport: HTMLElement, contentHeight: number) {
  const above = Math.min(FADE, Math.max(0, viewport.scrollTop));
  const below = Math.min(
    FADE,
    Math.max(0, contentHeight - viewport.clientHeight - viewport.scrollTop),
  );
  const mask = `linear-gradient(to bottom, transparent 0, black ${above}px, black calc(100% - ${below}px), transparent 100%)`;
  viewport.style.maskImage = mask;
  viewport.style.setProperty("-webkit-mask-image", mask);
}

function riseOffset(stream: HTMLElement) {
  try {
    const { transform } = getComputedStyle(stream);
    return transform && transform !== "none"
      ? new DOMMatrixReadOnly(transform).m42
      : 0;
  } catch {
    return 0;
  }
}

type StreamProps = {
  text: string;
  streaming?: boolean;
  height?: number;
  visible?: boolean;
  renderContent?: (text: string) => ReactNode;
};

export function ThinkingStreamViewport({
  text,
  streaming = false,
  height = 168,
  visible = true,
  renderContent,
}: StreamProps) {
  const viewportRef = useRef<HTMLElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const layoutHeight = useRef(0);
  const following = useRef(true);
  const wasFollowingStream = useRef(false);
  const rise = useRef<Animation | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  const followStream = streaming && visible;

  // biome-ignore lint/correctness/useExhaustiveDependencies: These props can change the measured layout.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const stream = streamRef.current;
    if (!viewport || !stream) return;
    const previousHeight = layoutHeight.current;
    // scrollHeight includes the overflow from an in-flight rise animation.
    layoutHeight.current = stream.getBoundingClientRect().height;
    const reopening = followStream && !wasFollowingStream.current;
    wasFollowingStream.current = followStream;
    if (reopening) following.current = true;
    if (reducedMotion || !followStream) rise.current?.cancel();
    if (
      followStream &&
      following.current &&
      (reopening || layoutHeight.current > previousHeight)
    ) {
      const before = viewport.scrollTop;
      viewport.scrollTop = Math.max(
        0,
        layoutHeight.current - viewport.clientHeight,
      );
      const moved = viewport.scrollTop - before;
      if (
        !reopening &&
        moved > 0 &&
        !reducedMotion &&
        typeof stream.animate === "function"
      ) {
        const from = riseOffset(stream) + moved;
        rise.current?.cancel();
        rise.current = stream.animate(
          [
            { transform: `translateY(${from}px)` },
            { transform: "translateY(0)" },
          ],
          { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
        );
      }
    }
    paintMask(viewport, layoutHeight.current);
  }, [text, followStream, height, reducedMotion, renderContent]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const stream = streamRef.current;
    if (!viewport || !stream || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      layoutHeight.current = stream.getBoundingClientRect().height;
      if (followStream && following.current) {
        viewport.scrollTop = Math.max(
          0,
          layoutHeight.current - viewport.clientHeight,
        );
      }
      paintMask(viewport, layoutHeight.current);
    });
    observer.observe(viewport);
    observer.observe(stream);
    return () => observer.disconnect();
  }, [followStream]);

  useEffect(() => () => rise.current?.cancel(), []);

  return (
    <section
      ref={viewportRef}
      data-slot="thinking-stream-viewport"
      aria-label="思考内容"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: The scroll region must be reachable with a keyboard.
      tabIndex={0}
      className="no-scrollbar overflow-y-auto [overflow-anchor:none]"
      style={{ maxHeight: height }}
      onScroll={(event) => {
        const viewport = event.currentTarget;
        following.current =
          layoutHeight.current - viewport.clientHeight - viewport.scrollTop <=
          SLACK;
        if (!following.current) rise.current?.cancel();
        paintMask(viewport, layoutHeight.current);
      }}
    >
      <div
        ref={streamRef}
        data-slot="thinking-stream"
        className="whitespace-pre-wrap break-words px-2 py-1 text-xs leading-relaxed text-muted-foreground"
      >
        {renderContent ? renderContent(text) : text}
      </div>
    </section>
  );
}

export function ThinkingBlock({
  open,
  defaultOpen,
  onOpenChange,
  label = "思考中",
  doneLabel = "思考过程",
  hideHeader = false,
  startedAt,
  duration,
  ...stream
}: StreamProps & {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  label?: string;
  doneLabel?: string;
  hideHeader?: boolean;
  startedAt?: number | undefined;
  duration?: number | undefined;
}) {
  const [picked, setPicked] = useState(defaultOpen);
  const expanded = open ?? picked ?? stream.streaming ?? false;
  const contentId = useId();
  if (hideHeader) return <ThinkingStreamViewport {...stream} />;
  return (
    <div data-slot="thinking-block">
      <button
        type="button"
        aria-controls={contentId}
        aria-expanded={expanded}
        className="group flex items-center gap-1.5 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-ring"
        onClick={() => {
          if (open === undefined) setPicked(!expanded);
          onOpenChange?.(!expanded);
        }}
      >
        {stream.streaming ? label : doneLabel}
        {stream.streaming && startedAt !== undefined ? (
          <LoadingStateClock startedAt={startedAt} className="text-xs" />
        ) : duration !== undefined ? (
          <span aria-hidden="true" className="tabular-nums">
            {duration.toFixed(1)}s
          </span>
        ) : null}
        <ChevronDown
          aria-hidden="true"
          className="size-3 transition-transform duration-200 group-aria-expanded:rotate-180 motion-reduce:transition-none"
        />
      </button>
      <AgentDisclosure open={expanded} id={contentId}>
        <ThinkingStreamViewport
          {...stream}
          visible={expanded && (stream.visible ?? true)}
        />
      </AgentDisclosure>
    </div>
  );
}

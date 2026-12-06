"use client";

import { cn } from "@/lib/utils";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion";

function hashString(input: string, seed: number) {
  let hash = seed;
  for (let index = 0; index < input.length; index++) {
    hash = (Math.imul(hash, 33) + input.charCodeAt(index)) >>> 0;
  }
  return hash;
}

const focalPairs = [
  ["50% 20%", "50% 80%"],
  ["30% 30%", "70% 70%"],
  ["70% 25%", "30% 75%"],
  ["25% 60%", "75% 40%"],
  ["50% 75%", "50% 25%"],
] as const;

function Flow({ seed }: { seed: string }) {
  const phase = hashString(seed, 5381) % 360;
  const reverse = hashString(seed, 15_485_863) % 2 === 0 ? 1 : -1;
  const pair =
    focalPairs[hashString(seed, 104_729) % focalPairs.length] ?? focalPairs[0];
  return (["a", "b"] as const).map((tone, index) => {
    const start = index
      ? phase + 120 + (hashString(seed, 52_711) % 120)
      : phase;
    const direction = index ? -reverse : reverse;
    return (
      <span
        key={tone}
        className="motif-flow-spin absolute left-1/2 top-1/2 aspect-square w-[220%] [transform:translate(-50%,-50%)_rotate(var(--flow-start))] mix-blend-multiply opacity-45 dark:mix-blend-screen dark:opacity-85"
        style={
          {
            "--flow-start": `${start}deg`,
            "--flow-end": `${start + direction * 360}deg`,
            animationDuration: `${(index ? 6.5 : 4.5) + (hashString(seed, index + 1) % 150) / 100}s`,
            background: `radial-gradient(ellipse at ${pair[index]}, var(--motif-flow-${tone}), transparent 62%)`,
          } as CSSProperties
        }
      />
    );
  });
}

export function useMediaReveal(
  pending: boolean,
  mediaSrc?: string,
  failed = false,
) {
  const ref = useRef<HTMLDivElement>(null);
  const [reveal, setReveal] = useState({
    pending,
    mediaSrc,
    awaiting: pending,
    failed: false,
  });
  if (
    pending !== reveal.pending ||
    mediaSrc !== reveal.mediaSrc ||
    (!pending && failed && reveal.awaiting)
  ) {
    setReveal({
      pending,
      mediaSrc,
      awaiting: pending || (Boolean(mediaSrc) && !failed && reveal.awaiting),
      failed: false,
    });
  }
  const loading =
    !failed && (pending || (reveal.awaiting && Boolean(mediaSrc)));
  const attempt = useRef(0);
  const decode = useRef<{
    image: HTMLImageElement;
    source: string;
    attempt: number;
  } | null>(null);

  useEffect(() => {
    if (!loading || pending || !mediaSrc) return;
    const id = ++attempt.current;
    const media = ref.current?.querySelector("img,video,audio");
    if (
      media instanceof HTMLImageElement &&
      media.complete &&
      media.naturalWidth > 0
    ) {
      void readyImage(media, id);
    } else if (media instanceof HTMLMediaElement) {
      if (media.readyState >= (media instanceof HTMLVideoElement ? 2 : 1)) {
        setReveal({ pending: false, mediaSrc, awaiting: false, failed: false });
      } else {
        media.preload = "auto";
      }
    }
    return () => {
      ++attempt.current;
    };
  }, [loading, pending, mediaSrc]);

  async function readyImage(image: HTMLImageElement, id: number) {
    const source = image.currentSrc || image.src;
    if (
      decode.current?.image === image &&
      decode.current.source === source &&
      decode.current.attempt === id
    )
      return;
    decode.current = { image, source, attempt: id };
    let error = false;
    try {
      await image.decode?.();
    } catch {
      error = !image.complete || image.naturalWidth === 0;
    }
    if (
      attempt.current === id &&
      ref.current?.contains(image) &&
      source === (image.currentSrc || image.src)
    ) {
      setReveal({ pending: false, mediaSrc, awaiting: false, failed: error });
    }
  }

  function ready() {
    if (pending || !mediaSrc || !loading) return;
    ++attempt.current;
    setReveal({ pending: false, mediaSrc, awaiting: false, failed: false });
  }

  return {
    ref,
    loading,
    failed: failed || reveal.failed,
    onLoadCapture: (event: React.SyntheticEvent) => {
      if (
        loading &&
        !pending &&
        mediaSrc &&
        event.target instanceof HTMLImageElement
      ) {
        void readyImage(event.target, attempt.current);
      }
    },
    onLoadedDataCapture: (event: React.SyntheticEvent) => {
      if (event.target instanceof HTMLVideoElement) ready();
    },
    onLoadedMetadataCapture: (event: React.SyntheticEvent) => {
      if (event.target instanceof HTMLAudioElement) ready();
    },
    onErrorCapture: (event: React.SyntheticEvent) => {
      if (
        loading &&
        !pending &&
        mediaSrc &&
        (event.target instanceof HTMLImageElement ||
          event.target instanceof HTMLMediaElement)
      ) {
        ++attempt.current;
        setReveal({ pending: false, mediaSrc, awaiting: false, failed: true });
      }
    },
  };
}

export function GenerationOverlay({
  pending,
  mediaSrc,
  seed,
  children,
  overlay,
  loadingLabel,
  loadingText,
  failureLabel,
  failed,
  className,
  style,
}: {
  pending: boolean;
  mediaSrc?: string | undefined;
  seed?: string | undefined;
  children?: ReactNode;
  overlay?: ReactNode;
  loadingLabel?: string | undefined;
  loadingText?: string | undefined;
  failureLabel?: string | undefined;
  failed?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const id = useId();
  const reduced = usePrefersReducedMotion();
  const {
    loading,
    failed: mediaFailed,
    ...media
  } = useMediaReveal(pending, mediaSrc, failed);
  const [showFlow, setShowFlow] = useState(loading);
  useEffect(() => {
    if (loading) {
      setShowFlow(true);
      return;
    }
    if (reduced) {
      setShowFlow(false);
      return;
    }
    const timer = window.setTimeout(() => setShowFlow(false), 360);
    return () => window.clearTimeout(timer);
  }, [loading, reduced]);
  return (
    <div
      className={cn("relative isolate overflow-hidden", className)}
      style={style}
      aria-busy={loading}
    >
      <div
        {...media}
        inert={loading}
        className={cn(
          "h-full w-full transition-[opacity,filter] duration-[360ms] motion-reduce:transition-none",
          loading && "opacity-0 blur-xl",
        )}
      >
        {children}
      </div>
      {(loading || (showFlow && !reduced)) && (
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 overflow-hidden bg-muted transition-opacity duration-[360ms] motion-reduce:transition-none",
            !loading && "opacity-0",
          )}
        >
          <div className="absolute inset-0 animate-pulse bg-foreground/[0.04] motion-reduce:animate-none" />
          <Flow seed={seed ?? id} />
        </div>
      )}
      {loading && loadingLabel && (
        <output
          aria-label={loadingLabel}
          aria-busy="true"
          className="pointer-events-none absolute inset-0 grid place-items-center"
        >
          <span
            aria-hidden="true"
            className="size-7 rounded-full border-2 border-foreground/25 border-t-foreground motion-safe:animate-spin"
          />
          <span className="sr-only">{loadingText ?? loadingLabel}</span>
        </output>
      )}
      {mediaFailed && failureLabel && (
        <div
          role="alert"
          className="absolute inset-x-0 bottom-0 bg-card/90 p-2 text-xs text-destructive"
        >
          {failureLabel}
        </div>
      )}
      {overlay}
    </div>
  );
}

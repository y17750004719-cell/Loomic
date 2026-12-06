"use client";

import { useEffect, useRef } from "react";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion";

export function FlowEdge({
  path,
  active,
  strokeWidth = 2,
}: {
  path: string;
  active: boolean;
  strokeWidth?: number | undefined;
}) {
  const ref = useRef<SVGGElement>(null);
  const reduced = usePrefersReducedMotion();
  useEffect(() => {
    if (!active || reduced) return;
    const tracks = ref.current?.querySelectorAll("path") ?? [];
    const animations = Array.from(tracks, (track, index) =>
      track.animate?.(
        [
          { strokeDashoffset: index === 0 ? 20 : 16 },
          { offset: 0.85, strokeDashoffset: -100 },
          { strokeDashoffset: -100 },
        ],
        {
          duration: 1400,
          easing: "linear",
          iterations: Number.POSITIVE_INFINITY,
        },
      ),
    );
    return () => {
      for (const animation of animations) animation?.cancel();
    };
  }, [active, reduced]);
  if (!active) return null;

  return (
    <g
      ref={ref}
      focusable="false"
      pointerEvents="none"
      fill="none"
      strokeLinecap="round"
    >
      <path
        d={path}
        pathLength={100}
        stroke="var(--edge-glow)"
        strokeOpacity={0.32}
        strokeWidth={strokeWidth * 2.4}
        strokeDasharray="20 120"
        strokeDashoffset={reduced ? -40 : 20}
      />
      <path
        d={path}
        pathLength={100}
        stroke="var(--edge-core)"
        strokeOpacity={0.95}
        strokeWidth={strokeWidth * 1.15}
        strokeDasharray="16 124"
        strokeDashoffset={reduced ? -40 : 16}
      />
    </g>
  );
}

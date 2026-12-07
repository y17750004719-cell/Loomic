"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion";

type Endpoints = {
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
};

export interface FlowEdgeProps extends Endpoints {
  path: string;
  active: boolean;
  strokeWidth?: number | undefined;
  duration?: number | undefined;
  rest?: number | undefined;
  streak?: number | undefined;
  glow?: number | undefined;
}

const FADE_MS = 320;
const coordinate = String.raw`([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)`;
const point = `${coordinate}[\\s,]+${coordinate}`;
const cubic = new RegExp(
  `^\\s*M\\s*${point}\\s*C\\s*${point}[\\s,]+${point}[\\s,]+${point}\\s*$`,
);

export function computeFlowEdgeGeometry(
  path: string,
  { sourceX, sourceY, targetX, targetY }: Endpoints,
  bleed: number,
) {
  const coordinates = cubic.exec(path)?.slice(1).map(Number);
  const points: [number, number][] = [
    [sourceX, sourceY],
    [targetX, targetY],
  ];
  if (coordinates?.every(Number.isFinite)) {
    for (let index = 0; index < coordinates.length; index += 2) {
      const x = coordinates[index];
      const y = coordinates[index + 1];
      if (x !== undefined && y !== undefined) points.push([x, y]);
    }
  }
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const angle = Math.hypot(dx, dy) > 1e-3 ? Math.atan2(dy, dx) : 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const longitudinal = points.map(
    ([x, y]) => (x - sourceX) * cos + (y - sourceY) * sin,
  );
  const perpendicular = points.map(
    ([x, y]) => -(x - sourceX) * sin + (y - sourceY) * cos,
  );
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    bounds: {
      x: minX - bleed,
      y: minY - bleed,
      width: Math.max(1, Math.max(...xs) - minX) + bleed * 2,
      height: Math.max(1, Math.max(...ys) - minY) + bleed * 2,
    },
    angleDeg: (angle * 180) / Math.PI,
    uMin: Math.min(...longitudinal),
    uMax: Math.max(...longitudinal),
    nMin: Math.min(...perpendicular),
    nMax: Math.max(...perpendicular),
  };
}

export function FlowEdge({
  path,
  active,
  sourceX,
  sourceY,
  targetX,
  targetY,
  strokeWidth = 2,
  duration = 1400,
  rest = 0.28,
  streak = 0.2,
  glow = 2.5,
}: FlowEdgeProps) {
  const uid = `flow-edge-${useId().replaceAll(/[^a-zA-Z0-9_-]/g, "")}`;
  const band = useRef<SVGRectElement>(null);
  const pass = useRef<Animation | null>(null);
  const reduced = usePrefersReducedMotion();
  const [rendered, setRendered] = useState(active);
  const mounted = active || (rendered && !reduced);
  const bleed = Math.ceil(strokeWidth + glow * 3);
  const geometry = mounted
    ? computeFlowEdgeGeometry(
        path,
        { sourceX, sourceY, targetX, targetY },
        bleed,
      )
    : null;
  const length = geometry ? geometry.uMax - geometry.uMin : 0;
  const travelSpan = length + bleed * 2;
  const bandWidth = Math.max(24, Math.max(1, length) * streak);

  useEffect(() => {
    if (active) setRendered(true);
    else if (rendered) {
      if (reduced) setRendered(false);
      else {
        const timer = window.setTimeout(() => setRendered(false), FADE_MS + 30);
        return () => window.clearTimeout(timer);
      }
    }
  }, [active, reduced, rendered]);

  useLayoutEffect(() => {
    if (!mounted || reduced) return;
    const clampedRest = Math.min(0.99, Math.max(0, rest || 0));
    const exit = `translateX(${travelSpan}px)`;
    const animation = band.current?.animate?.(
      [
        { offset: 0, transform: `translateX(${-bandWidth}px)` },
        { offset: 1 - clampedRest, transform: exit },
        ...(clampedRest > 0 ? [{ offset: 1, transform: exit }] : []),
      ],
      { duration, easing: "linear", iterations: Number.POSITIVE_INFINITY },
    );
    if (!animation) return;
    pass.current = animation;
    return () => {
      animation.cancel();
      pass.current = null;
    };
  }, [bandWidth, duration, mounted, reduced, rest, travelSpan]);

  useLayoutEffect(() => {
    // Reactivation during the fade reuses the animation but starts a new pass.
    if (active && !reduced && pass.current) pass.current.currentTime = 0;
  }, [active, reduced]);

  if (!geometry) return null;
  const { bounds, angleDeg, uMin, nMin, nMax } = geometry;
  const parked = (travelSpan - bandWidth) / 2;

  return (
    // biome-ignore lint/a11y/noAriaHiddenOnFocusable: This decorative SVG group has no focusable descendants.
    <g
      aria-hidden="true"
      focusable="false"
      pointerEvents="none"
      fill="none"
      strokeLinecap="round"
    >
      <defs>
        <linearGradient id={`${uid}-fade`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#fff" stopOpacity="0" />
          <stop offset="22%" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="50%" stopColor="#fff" stopOpacity="1" />
          <stop offset="80%" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={`${uid}-mask`} maskUnits="userSpaceOnUse" {...bounds}>
          <g transform={`translate(${sourceX} ${sourceY}) rotate(${angleDeg})`}>
            <rect
              ref={band}
              x={uMin - bleed}
              y={nMin - bleed}
              width={bandWidth}
              height={nMax - nMin + bleed * 2}
              fill={`url(#${uid}-fade)`}
              style={{
                opacity: active ? 1 : 0,
                transform: `translateX(${parked}px)`,
                transition: reduced ? "none" : `opacity ${FADE_MS}ms ease-out`,
              }}
            />
          </g>
        </mask>
        {glow > 0 && (
          <filter
            id={`${uid}-blur`}
            filterUnits="userSpaceOnUse"
            colorInterpolationFilters="sRGB"
            {...bounds}
          >
            <feGaussianBlur stdDeviation={glow} />
          </filter>
        )}
      </defs>
      <g mask={`url(#${uid}-mask)`}>
        {glow > 0 && (
          <path
            d={path}
            filter={`url(#${uid}-blur)`}
            stroke="var(--edge-glow)"
            strokeOpacity={0.6}
            strokeWidth={strokeWidth * 2}
          />
        )}
        <path d={path} stroke="var(--edge-core)" strokeWidth={strokeWidth} />
      </g>
    </g>
  );
}

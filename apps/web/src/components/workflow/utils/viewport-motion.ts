import type { Viewport } from "@xyflow/react";

const DAMPING_MS = 55;
const MAX_DURATION_MS = 300;
const EPSILON = 0.15;

export type ViewportMotionOptions = {
  dampingMs?: number;
  maxDurationMs?: number;
  epsilon?: number;
};

export function createViewportMotion({
  read,
  write,
  settle,
}: {
  read: () => Viewport;
  write: (viewport: Viewport) => void;
  settle: (viewport: Viewport) => void;
}) {
  let motion: {
    target: Viewport;
    previousTime: number;
    inputTime: number;
    frame: number;
    options: Required<ViewportMotionOptions>;
  } | null = null;
  let applying = false;

  function tick(now: number) {
    if (!motion) return;
    const current = read();
    // Damping follows elapsed time so 60 Hz and 120 Hz displays feel the same.
    const elapsed = Math.max(0, now - motion.previousTime);
    const { dampingMs, maxDurationMs, epsilon } = motion.options;
    const alpha = 1 - Math.exp(-elapsed / dampingMs);
    const target = motion.target;
    const done =
      now - motion.inputTime >= maxDurationMs ||
      (Math.hypot(target.x - current.x, target.y - current.y) < epsilon &&
        Math.abs(target.zoom - current.zoom) < 0.0002);
    const next = done
      ? target
      : {
          x: current.x + (target.x - current.x) * alpha,
          y: current.y + (target.y - current.y) * alpha,
          zoom: current.zoom + (target.zoom - current.zoom) * alpha,
        };
    applying = true;
    try {
      write(next);
    } finally {
      applying = false;
    }
    if (done) {
      motion = null;
      settle(read());
    } else {
      motion.previousTime = Math.max(now, motion.previousTime);
      motion.frame = requestAnimationFrame(tick);
    }
  }

  return {
    get running() {
      return motion !== null;
    },
    get applying() {
      return applying;
    },
    get target() {
      return motion?.target;
    },
    moveTo(
      target: Viewport,
      {
        dampingMs = DAMPING_MS,
        maxDurationMs = MAX_DURATION_MS,
        epsilon = EPSILON,
      }: ViewportMotionOptions = {},
    ) {
      const now = performance.now();
      const options = { dampingMs, maxDurationMs, epsilon };
      if (motion) {
        motion.target = target;
        motion.inputTime = now;
        motion.options = options;
      } else {
        motion = {
          target,
          previousTime: now,
          inputTime: now,
          frame: requestAnimationFrame(tick),
          options,
        };
      }
    },
    stop(commit = true) {
      if (!motion) return;
      cancelAnimationFrame(motion.frame);
      motion = null;
      if (commit) settle(read());
    },
  };
}

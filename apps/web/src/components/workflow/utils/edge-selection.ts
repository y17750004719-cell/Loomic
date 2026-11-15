import type { Rect, XYPosition } from "@xyflow/react";

function segmentIntersectsRect(start: XYPosition, end: XYPosition, rect: Rect) {
  let enter = 0;
  let exit = 1;
  for (const [axis, size] of [
    ["x", "width"],
    ["y", "height"],
  ] as const) {
    const delta = end[axis] - start[axis];
    const min = rect[axis];
    const max = min + rect[size];
    if (delta === 0) {
      if (start[axis] < min || start[axis] > max) return false;
    } else {
      const first = (min - start[axis]) / delta;
      const last = (max - start[axis]) / delta;
      enter = Math.max(enter, Math.min(first, last));
      exit = Math.min(exit, Math.max(first, last));
      if (enter > exit) return false;
    }
  }
  return true;
}

export function edgeIntersectsRect(
  path: SVGPathElement,
  rect: Rect,
  zoom: number,
) {
  const bounds = path.getBBox();
  if (
    bounds.x > rect.x + rect.width ||
    bounds.x + bounds.width < rect.x ||
    bounds.y > rect.y + rect.height ||
    bounds.y + bounds.height < rect.y
  )
    return false;

  const length = path.getTotalLength();
  const steps = Math.max(1, Math.ceil((length * zoom) / 2));
  let previous = path.getPointAtLength(0);
  // shortcut: approximate curves every 2 screen pixels; use analytic intersections for subpixel selection.
  for (let step = 1; step <= steps; step++) {
    const point = path.getPointAtLength((length * step) / steps);
    if (segmentIntersectsRect(previous, point, rect)) return true;
    previous = point;
  }
  return false;
}

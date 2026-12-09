import { useWorkflowViewportMotion } from "@/components/workflow/hooks/use-workflow-viewport-motion";
import { createViewportMotion } from "@/components/workflow/utils/viewport-motion";
import { act, cleanup, fireEvent, renderHook } from "@testing-library/react";
import type { Viewport } from "@xyflow/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const flow = vi.hoisted(() => ({
  getViewport: vi.fn(),
  setViewport: vi.fn(),
  getState: vi.fn(() => ({ transform: [0, 0, 1], userSelectionActive: false })),
  setState: vi.fn(),
  subscribe: () => () => {},
}));
vi.mock("@xyflow/react", () => ({
  useReactFlow: () => flow,
  useStoreApi: () => flow,
}));

let now = 0;
let nextFrame = 0;
let frames = new Map<number, FrameRequestCallback>();
let viewport: Viewport;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  now = 0;
  nextFrame = 0;
  frames = new Map();
  viewport = { x: 0, y: 0, zoom: 1 };
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback);
    return nextFrame;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  flow.getViewport.mockImplementation(() => viewport);
  flow.getState.mockReturnValue({
    transform: [0, 0, 1],
    userSelectionActive: false,
  });
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function step(elapsed = 1000 / 60) {
  now += elapsed;
  const callbacks = [...frames.values()];
  frames.clear();
  act(() => {
    for (const callback of callbacks) callback(now);
    vi.runOnlyPendingTimers();
  });
}

function finish() {
  for (let i = 0; frames.size && i < 75; i++) step();
  expect(frames.size).toBe(0);
}

function setup(reducedMotion = false, rightInset = 0) {
  const container = document.createElement("section");
  const pane = document.createElement("div");
  pane.className = "react-flow";
  container.append(pane);
  document.body.append(container);
  vi.spyOn(container, "getBoundingClientRect").mockReturnValue(
    new DOMRect(50, 30, 1200, 800),
  );
  const onSettled = vi.fn();
  const hook = renderHook(() =>
    useWorkflowViewportMotion(
      { current: container },
      reducedMotion,
      onSettled,
      undefined,
      rightInset,
    ),
  );
  flow.setViewport.mockImplementation((next: Viewport) => {
    hook.result.current.onMoveStart(null, viewport);
    viewport = next;
    hook.result.current.onMove(null, next);
    setTimeout(() => hook.result.current.onMoveEnd(null, next), 0);
    return Promise.resolve(true);
  });
  return { ...hook, container, pane, onSettled };
}

function wheel(element: Element, deltaY = -100) {
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    deltaY,
    clientX: 350,
    clientY: 230,
  });
  act(() => element.dispatchEvent(event));
  return event;
}

it("damps wheel input between events and settles once with the cursor anchor fixed", () => {
  const { pane, onSettled } = setup();
  expect(wheel(pane).defaultPrevented).toBe(true);
  const targetZoom = 2 ** 0.2;
  expect(viewport.zoom).toBe(1);
  for (let i = 0; i < 4; i++) {
    step();
    expect(viewport.zoom).toBeGreaterThan(1);
    expect(viewport.zoom).toBeLessThan(targetZoom);
    expect((300 - viewport.x) / viewport.zoom).toBeCloseTo(300);
    expect((200 - viewport.y) / viewport.zoom).toBeCloseTo(200);
    expect(onSettled).not.toHaveBeenCalled();
  }
  finish();
  expect(viewport.zoom).toBe(targetZoom);
  expect(onSettled).toHaveBeenCalledExactlyOnceWith(viewport);
});

it("accumulates rapid wheel input and clamps zoom at both limits", () => {
  const { pane } = setup();
  wheel(pane);
  wheel(pane);
  wheel(pane);
  finish();
  expect(viewport.zoom).toBeCloseTo(2 ** 0.6);
  wheel(pane, -10000);
  finish();
  expect(viewport.zoom).toBe(2);
  wheel(pane, 10000);
  finish();
  expect(viewport.zoom).toBe(0.2);
});

it("does not reverse when the first frame timestamp precedes the wheel event", () => {
  const { pane } = setup();
  now = 100;
  wheel(pane);
  const callback = [...frames.values()][0];
  frames.clear();
  act(() => callback?.(90));
  expect(viewport).toEqual({ x: 0, y: 0, zoom: 1 });
  step();
  expect(viewport.zoom).toBeGreaterThan(1);
  finish();
});

it("reverses smoothly and settles to the new wheel target within 200 ms", () => {
  const { pane, onSettled } = setup();
  wheel(pane);
  step();
  const zoom = viewport.zoom;
  wheel(pane, 25);
  const target = zoom * 2 ** -0.05;
  step();
  expect(viewport.zoom).toBeLessThan(zoom);
  expect(viewport.zoom).toBeGreaterThan(target);
  for (let i = 1; i < 12; i++) step();
  expect(viewport.zoom).toBe(target);
  expect(frames.size).toBe(0);
  expect(onSettled).toHaveBeenCalledExactlyOnceWith(viewport);
});

it("anchors the next wheel event at its new cursor position", () => {
  const { pane } = setup();
  wheel(pane);
  step();
  const anchor = {
    x: (100 - viewport.x) / viewport.zoom,
    y: (50 - viewport.y) / viewport.zoom,
  };
  fireEvent.wheel(pane, { deltaY: -50, clientX: 150, clientY: 80 });
  finish();
  expect((100 - viewport.x) / viewport.zoom).toBeCloseTo(anchor.x);
  expect((50 - viewport.y) / viewport.zoom).toBeCloseTo(anchor.y);
});

it("uses elapsed time so 60 Hz and 120 Hz reach the same viewport", () => {
  function sample(hz: number) {
    now = 0;
    viewport = { x: 0, y: 0, zoom: 1 };
    const motion = createViewportMotion({
      read: () => viewport,
      write: (next) => {
        viewport = next;
      },
      settle: vi.fn(),
    });
    motion.moveTo({ x: 150, y: -75, zoom: 1.5 });
    for (let i = 0; i < hz / 10; i++) step(1000 / hz);
    const result = viewport;
    motion.stop(false);
    return result;
  }
  const at60Hz = sample(60);
  const at120Hz = sample(120);
  expect(at60Hz.x).toBeCloseTo(at120Hz.x, 8);
  expect(at60Hz.zoom).toBeCloseTo(at120Hz.zoom, 8);
});

it("decelerates exponentially and reaches a custom target without overshoot", () => {
  const target = { x: 600, y: -200, zoom: 1 };
  const settle = vi.fn();
  const motion = createViewportMotion({
    read: () => viewport,
    write: (next) => {
      viewport = next;
    },
    settle,
  });
  motion.moveTo(target, { dampingMs: 165, maxDurationMs: 1150, epsilon: 0.25 });
  let previousStep = Number.POSITIVE_INFINITY;
  for (let elapsed = 50; elapsed <= 1100; elapsed += 50) {
    const previous = viewport;
    step(50);
    const dx = viewport.x - previous.x;
    expect(dx).toBeGreaterThan(0);
    expect(dx).toBeLessThan(previousStep);
    expect(viewport.x).toBeCloseTo(
      target.x * (1 - Math.exp(-elapsed / 165)),
      8,
    );
    expect(viewport.y).toBeGreaterThan(target.y);
    previousStep = dx;
  }
  expect(settle).not.toHaveBeenCalled();
  step(50);
  expect(viewport).toEqual(target);
  expect(settle).toHaveBeenCalledExactlyOnceWith(target);
  expect(frames.size).toBe(0);

  const near = { ...target, x: target.x + 0.2 };
  motion.moveTo(near, { epsilon: 0.25 });
  step(1);
  expect(viewport).toEqual(near);
  expect(frames.size).toBe(0);
});

it("redirects from the displayed position on the same frame loop and stops immediately", () => {
  const settle = vi.fn();
  const motion = createViewportMotion({
    read: () => viewport,
    write: (next) => {
      viewport = next;
    },
    settle,
  });
  motion.moveTo({ x: 500, y: 0, zoom: 1 }, { dampingMs: 165 });
  step(100);
  const before = viewport;
  const frame = nextFrame;
  motion.moveTo({ x: -300, y: 0, zoom: 1 }, { dampingMs: 165 });
  expect(viewport).toBe(before);
  expect(nextFrame).toBe(frame);
  step(20);
  expect(viewport.x).toBeCloseTo(
    before.x + (-300 - before.x) * (1 - Math.exp(-20 / 165)),
    8,
  );
  const stopped = viewport;
  motion.stop();
  expect(frames.size).toBe(0);
  step(400);
  expect(viewport).toBe(stopped);
  expect(settle).toHaveBeenCalledExactlyOnceWith(stopped);
});

const agentNode = {
  position: { x: 1000, y: 600 },
  width: 400,
  measured: { width: 999, height: 200 },
};

it.each([0.75, 1.5])(
  "centers an Agent node in the usable area throughout a %s zoom follow",
  (zoom) => {
    const { result, onSettled } = setup(false, 400);
    viewport = { x: 80, y: -40, zoom };
    act(() => result.current.focusNode(agentNode));
    expect(flow.setViewport).not.toHaveBeenCalled();
    step();
    expect(viewport.x).toBeLessThan(80);
    expect(onSettled).not.toHaveBeenCalled();
    finish();
    expect(viewport).toEqual({
      x: 400 - 1200 * zoom,
      y: 400 - 700 * zoom,
      zoom,
    });
    expect(
      flow.setViewport.mock.calls.every(([next]) => next.zoom === zoom),
    ).toBe(true);
    expect(onSettled).toHaveBeenCalledExactlyOnceWith(viewport);
  },
);

it("uses window dimensions for a reduced-motion focus when the container is unmeasured", () => {
  const { result, container, onSettled } = setup(true, 400);
  vi.mocked(container.getBoundingClientRect).mockReturnValue(new DOMRect());
  act(() => result.current.focusNode(agentNode));
  expect(viewport).toEqual({
    x: (window.innerWidth - 400) / 2 - 1200,
    y: window.innerHeight / 2 - 700,
    zoom: 1,
  });
  expect(flow.setViewport).toHaveBeenCalledExactlyOnceWith(viewport);
  expect(onSettled).toHaveBeenCalledExactlyOnceWith(viewport);
  expect(frames.size).toBe(0);
  act(() => result.current.focusNode(agentNode));
  expect(flow.setViewport).toHaveBeenCalledTimes(1);
});

it.each(["pointerdown", "keydown", "onMoveStart"])(
  "immediately interrupts camera follow on %s",
  (event) => {
    const { result, onSettled } = setup();
    act(() => result.current.focusNode(agentNode));
    step();
    const stopped = viewport;
    if (event === "onMoveStart") {
      act(() =>
        result.current.onMoveStart(new MouseEvent("mousedown"), viewport),
      );
      act(() => result.current.onMoveEnd(new MouseEvent("mouseup"), viewport));
    } else {
      fireEvent(window, new Event(event));
    }
    expect(frames.size).toBe(0);
    step();
    expect(viewport).toEqual(stopped);
    expect(onSettled).toHaveBeenCalledExactlyOnceWith(stopped);
  },
);

it("hands camera follow over to wheel damping at the displayed viewport", () => {
  const { pane, result, onSettled } = setup();
  act(() => result.current.focusNode(agentNode));
  step();
  const stopped = viewport;
  expect(wheel(pane).defaultPrevented).toBe(true);
  expect(onSettled).toHaveBeenCalledExactlyOnceWith(stopped);
  expect(viewport).toBe(stopped);
  step(28);
  const targetZoom = 2 ** 0.2;
  expect(viewport.zoom).toBeCloseTo(
    1 + (targetZoom - 1) * (1 - Math.exp(-1)),
    8,
  );
  finish();
  expect(viewport.zoom).toBe(targetZoom);
  expect(onSettled).toHaveBeenLastCalledWith(viewport);
});

function panGesture(
  handlers: ReturnType<typeof useWorkflowViewportMotion>,
  pause = 0,
) {
  act(() => handlers.onMoveStart(new MouseEvent("mousedown"), viewport));
  for (let i = 0; i < 4; i++) {
    now += 16;
    viewport = { ...viewport, x: viewport.x + 20, y: viewport.y + 10 };
    act(() => handlers.onMove(new MouseEvent("mousemove"), viewport));
  }
  now += pause;
  act(() => handlers.onMoveEnd(new MouseEvent("mouseup"), viewport));
}

it("tracks the drag directly then decelerates briefly after release", () => {
  const { result, onSettled } = setup();
  panGesture(result.current);
  expect(viewport).toEqual({ x: 80, y: 40, zoom: 1 });
  expect(flow.setViewport).not.toHaveBeenCalled();
  expect(onSettled).not.toHaveBeenCalled();
  step();
  const firstStep = viewport.x - 80;
  expect(firstStep).toBeGreaterThan(0);
  const x = viewport.x;
  step();
  expect(viewport.x - x).toBeLessThan(firstStep);
  finish();
  expect(viewport.x).toBeGreaterThan(80);
  expect(viewport.x).toBeLessThan(163);
  expect(onSettled).toHaveBeenCalledExactlyOnceWith(viewport);
});

it("does not fling after holding still or after a pinch changes zoom", () => {
  const { result, onSettled } = setup();
  panGesture(result.current, 100);
  expect(frames.size).toBe(0);
  expect(onSettled).toHaveBeenCalledTimes(1);
  act(() => result.current.onMoveStart(new MouseEvent("mousedown"), viewport));
  now += 16;
  viewport = { x: 100, y: 40, zoom: 1.1 };
  act(() => result.current.onMove(new MouseEvent("mousemove"), viewport));
  act(() => result.current.onMoveEnd(new MouseEvent("mouseup"), viewport));
  expect(frames.size).toBe(0);
});

it("uses recent drag velocity after a long pause and ignores stale animation end events", () => {
  const { result } = setup();
  act(() => result.current.onMoveStart(new MouseEvent("mousedown"), viewport));
  now += 1000;
  for (let i = 0; i < 4; i++) {
    now += 16;
    viewport = { ...viewport, x: viewport.x + 20 };
    act(() => result.current.onMove(new MouseEvent("mousemove"), viewport));
    act(() => result.current.onMoveEnd(null, viewport));
  }
  act(() => result.current.onMoveEnd(new MouseEvent("mouseup"), viewport));
  expect(frames.size).toBe(1);
  step();
  expect(viewport.x).toBeGreaterThan(80);
  finish();
});

it.each(["pointerdown", "keydown", "blur"])(
  "stops at the displayed viewport on %s",
  (event) => {
    const { pane, onSettled } = setup();
    wheel(pane);
    step();
    const stopped = viewport;
    fireEvent(window, new Event(event));
    step();
    expect(viewport).toEqual(stopped);
    expect(frames.size).toBe(0);
    expect(onSettled).toHaveBeenCalledExactlyOnceWith(stopped);
  },
);

it("yields to programmatic moves and cancels animation on unmount", () => {
  const { pane, result, unmount } = setup();
  wheel(pane);
  step();
  act(() => result.current.onMoveStart(null, viewport));
  viewport = { x: 100, y: 200, zoom: 0.5 };
  act(() => result.current.onMove(null, viewport));
  step();
  expect(viewport).toEqual({ x: 100, y: 200, zoom: 0.5 });
  expect(frames.size).toBe(0);
  wheel(pane);
  unmount();
  expect(frames.size).toBe(0);
});

it("leaves reduced motion, editors and active box selections with native handling", () => {
  const reduced = setup(true);
  expect(wheel(reduced.pane).defaultPrevented).toBe(false);
  panGesture(reduced.result.current);
  expect(frames.size).toBe(0);
  reduced.unmount();
  const { pane } = setup();
  const editor = document.createElement("textarea");
  const panel = document.createElement("div");
  panel.className = "nowheel";
  pane.append(editor, panel);
  expect(wheel(editor).defaultPrevented).toBe(false);
  expect(wheel(panel).defaultPrevented).toBe(false);
  flow.getState.mockReturnValue({
    transform: [0, 0, 1],
    userSelectionActive: true,
  });
  expect(wheel(pane).defaultPrevented).toBe(false);
  expect(frames.size).toBe(0);
});

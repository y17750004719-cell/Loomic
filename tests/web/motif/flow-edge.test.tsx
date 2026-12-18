import "@testing-library/jest-dom/vitest";
import {
  FlowEdge,
  computeFlowEdgeGeometry,
} from "@/components/ui/motif/flow-edge";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const horizontal = {
  path: "M0,0 C25,0 75,0 100,0",
  sourceX: 0,
  sourceY: 0,
  targetX: 100,
  targetY: 0,
};

it.each([
  { ...horizontal, angle: 0, width: 120, height: 21 },
  {
    path: "M100,0 C75,0 25,0 0,0",
    sourceX: 100,
    sourceY: 0,
    targetX: 0,
    targetY: 0,
    angle: 180,
    width: 120,
    height: 21,
  },
  {
    path: "M0 100 C0 75 0 25 0 0",
    sourceX: 0,
    sourceY: 100,
    targetX: 0,
    targetY: 0,
    angle: -90,
    width: 21,
    height: 120,
  },
])(
  "projects the mask from source to target at $angle°",
  ({ path, sourceX, sourceY, targetX, targetY, angle, width, height }) => {
    const endpoints = { sourceX, sourceY, targetX, targetY };
    const { container } = render(
      <svg aria-hidden="true">
        <FlowEdge path={path} {...endpoints} active />
      </svg>,
    );
    expect(container.querySelectorAll("svg")).toHaveLength(1);
    const mask = container.querySelector("mask");
    expect(mask).toHaveAttribute("maskUnits", "userSpaceOnUse");
    expect(mask).toHaveAttribute("width", String(width));
    expect(mask).toHaveAttribute("height", String(height));
    expect(mask?.querySelector("g")).toHaveAttribute(
      "transform",
      `translate(${sourceX} ${sourceY}) rotate(${angle})`,
    );
  },
);

it("includes the entire control-point hull for an S curve that doubles back", () => {
  const path = "M-10.5,5 C-50.25,-30 125,60 100,5";
  const endpoints = { sourceX: -10.5, sourceY: 5, targetX: 100, targetY: 5 };
  const geometry = computeFlowEdgeGeometry(path, endpoints, 10);
  expect(geometry).toEqual({
    bounds: { x: -60.25, y: -40, width: 195.25, height: 110 },
    angleDeg: 0,
    uMin: -39.75,
    uMax: 135.5,
    nMin: -35,
    nMax: 55,
  });
  const { container } = render(
    <svg aria-hidden="true">
      <FlowEdge path={path} {...endpoints} active />
    </svg>,
  );
  expect(container.querySelector("mask rect")).toHaveAttribute("x", "-49.75");
  expect(container.querySelector("mask rect")).toHaveAttribute("height", "110");
  expect(container.querySelector("filter")).toHaveAttribute("width", "195.25");
  expect(container.querySelector("filter")).toHaveAttribute("height", "110");
});

it("uses endpoint bounds for an unsupported path and handles coincident endpoints", () => {
  expect(
    computeFlowEdgeGeometry(
      "M1 2 L1 2",
      { sourceX: 1, sourceY: 2, targetX: 1, targetY: 2 },
      10,
    ),
  ).toEqual({
    bounds: { x: -9, y: -8, width: 21, height: 21 },
    angleDeg: 0,
    uMin: 0,
    uMax: 0,
    nMin: 0,
    nMax: 0,
  });
});

it("isolates all SVG references per edge and renders the five-stop gradient and sRGB blur", () => {
  const { container } = render(
    <svg aria-hidden="true">
      <FlowEdge {...horizontal} active />
      <FlowEdge {...horizontal} active />
    </svg>,
  );
  const definitions = [...container.querySelectorAll("defs [id]")];
  expect(new Set(definitions.map((element) => element.id)).size).toBe(6);
  for (const edge of container.querySelectorAll("svg > g")) {
    const fade = edge.querySelector("linearGradient");
    const mask = edge.querySelector("mask");
    const blur = edge.querySelector("filter");
    expect(mask?.querySelector("rect")).toHaveAttribute(
      "fill",
      `url(#${fade?.id})`,
    );
    expect(edge.querySelector("g[mask]")).toHaveAttribute(
      "mask",
      `url(#${mask?.id})`,
    );
    expect(edge.querySelector("path[filter]")).toHaveAttribute(
      "filter",
      `url(#${blur?.id})`,
    );
    expect(
      Array.from(fade?.querySelectorAll("stop") ?? [], (stop) => [
        stop.getAttribute("offset"),
        stop.getAttribute("stop-opacity"),
      ]),
    ).toEqual([
      ["0%", "0"],
      ["22%", "0.22"],
      ["50%", "1"],
      ["80%", "0.22"],
      ["100%", "0"],
    ]);
    expect(blur).toHaveAttribute("filterUnits", "userSpaceOnUse");
    expect(blur).toHaveAttribute("color-interpolation-filters", "sRGB");
    expect(blur?.querySelector("feGaussianBlur")).toHaveAttribute(
      "stdDeviation",
      "2.5",
    );
  }
});

function mockAnimate() {
  const pass = { currentTime: 660, cancel: vi.fn() };
  const animate = vi.fn(() => pass);
  const descriptor = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "animate",
  );
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: animate,
  });
  return {
    animate,
    pass,
    restore() {
      if (descriptor)
        Object.defineProperty(Element.prototype, "animate", descriptor);
      else Reflect.deleteProperty(Element.prototype, "animate");
    },
  };
}

it.each([
  [-1, [0, 1]],
  [2, [0, 1 - 0.99, 1]],
  [Number.NaN, [0, 1]],
])("keeps WAAPI offsets valid with rest=%s", (rest, offsets) => {
  const { animate, restore } = mockAnimate();
  try {
    render(
      <svg aria-hidden="true">
        <FlowEdge {...horizontal} rest={rest} active />
      </svg>,
    );
    expect(animate).toHaveBeenCalledWith(
      offsets.map((offset) => expect.objectContaining({ offset })),
      expect.anything(),
    );
  } finally {
    restore();
  }
});

it("restarts at source, rests for 28%, and keeps moving during fade-out before unmounting", () => {
  vi.useFakeTimers();
  const { animate, pass, restore } = mockAnimate();
  try {
    const edge = (active: boolean) => (
      <svg aria-hidden="true">
        <FlowEdge {...horizontal} active={active} />
      </svg>
    );
    const { container, rerender } = render(edge(false));
    expect(container.querySelector("defs")).toBeNull();
    expect(animate).not.toHaveBeenCalled();
    rerender(edge(true));
    expect(pass.currentTime).toBe(0);
    expect(animate).toHaveBeenCalledWith(
      [
        { offset: 0, transform: "translateX(-24px)" },
        { offset: 0.72, transform: "translateX(120px)" },
        { offset: 1, transform: "translateX(120px)" },
      ],
      {
        duration: 1400,
        easing: "linear",
        iterations: Number.POSITIVE_INFINITY,
      },
    );
    const band = container.querySelector("mask rect");
    expect(band).toHaveStyle({
      opacity: "1",
      transition: "opacity 320ms ease-out",
    });
    rerender(edge(false));
    expect(band).toHaveStyle({ opacity: "0" });
    act(() => vi.advanceTimersByTime(320));
    expect(band).toBeInTheDocument();
    expect(pass.cancel).not.toHaveBeenCalled();
    pass.currentTime = 440;
    rerender(edge(true));
    expect(pass.currentTime).toBe(0);
    act(() => vi.advanceTimersByTime(350));
    expect(band).toBeInTheDocument();
    expect(animate).toHaveBeenCalledTimes(1);
    rerender(edge(false));
    act(() => vi.advanceTimersByTime(350));
    expect(container.querySelector("defs")).toBeNull();
    expect(container.querySelector("path")).toBeNull();
    expect(pass.cancel).toHaveBeenCalledOnce();
  } finally {
    restore();
  }
});

it("parks the streak in the middle with reduced motion and unloads immediately", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { animate, restore } = mockAnimate();
  try {
    const edge = (active: boolean) => (
      <svg aria-hidden="true">
        <FlowEdge {...horizontal} active={active} />
      </svg>
    );
    const { container, rerender } = render(edge(true));
    const band = container.querySelector("mask rect");
    expect(band).toHaveAttribute("x", "-10");
    expect(band).toHaveStyle({
      transform: "translateX(48px)",
      transition: "none",
      opacity: "1",
    });
    expect(animate).not.toHaveBeenCalled();
    rerender(edge(false));
    expect(container.querySelector("defs")).toBeNull();
  } finally {
    restore();
  }
});

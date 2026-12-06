import "@testing-library/jest-dom/vitest";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
import { FlowEdge } from "@/components/ui/motif/flow-edge";

it.each([
  "M0 0 C25 0 75 25 100 25",
  "M100 0 C165 80 -50 25 0 25",
  "M0 100 C0 75 0 25 0 0",
])("animates the normalized arc length of %s", (path) => {
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel }));
  const descriptor = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "animate",
  );
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: animate,
  });
  const { container, rerender } = render(
    <svg aria-hidden="true">
      <FlowEdge path={path} active={false} />
    </svg>,
  );
  expect(container.querySelector("path")).toBeNull();
  rerender(
    <svg aria-hidden="true">
      <FlowEdge path={path} active />
    </svg>,
  );
  expect(animate).toHaveBeenCalledTimes(2);
  for (const layer of container.querySelectorAll("path")) {
    expect(layer).toHaveAttribute("d", path);
    expect(layer).toHaveAttribute("pathLength", "100");
  }
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  rerender(
    <svg aria-hidden="true">
      <FlowEdge path={path} active />
    </svg>,
  );
  expect(container.querySelector("path")).toHaveAttribute(
    "stroke-dashoffset",
    "-40",
  );
  expect(cancel).toHaveBeenCalledTimes(2);
  if (descriptor)
    Object.defineProperty(Element.prototype, "animate", descriptor);
  else Reflect.deleteProperty(Element.prototype, "animate");
});

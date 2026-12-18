import "@testing-library/jest-dom/vitest";
import {
  ThinkingBlock,
  ThinkingStreamViewport,
} from "@/components/ui/motif/thinking-block";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function layout() {
  let contentHeight = 80;
  const animate = vi.fn(() => ({ cancel: vi.fn() }));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return DOMRect.fromRect({
        height: this.dataset.slot === "thinking-stream" ? contentHeight : 168,
      });
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(168);
  // An active translate can add overflow, which the viewport must ignore.
  const scrollHeight = vi
    .spyOn(HTMLElement.prototype, "scrollHeight", "get")
    .mockReturnValue(1000);
  return {
    animate,
    scrollHeight,
    resize(height: number) {
      contentHeight = height;
    },
    viewport() {
      const view = screen.getByRole("region", { name: "思考内容" });
      Object.defineProperty(view.firstElementChild, "animate", {
        value: animate,
      });
      return view;
    },
  };
}

it("fades only hidden edges and follows appended lines with a WAAPI rise", () => {
  const geometry = layout();
  const { rerender } = render(
    <ThinkingStreamViewport text="short" streaming />,
  );
  const viewport = geometry.viewport();
  expect(viewport).toHaveStyle({ maxHeight: "168px" });
  expect(viewport).toHaveClass(
    "no-scrollbar",
    "overflow-y-auto",
    "[overflow-anchor:none]",
  );
  expect(viewport.style.maskImage).toContain(
    "black 0px, black calc(100% - 0px)",
  );
  geometry.resize(230);
  rerender(<ThinkingStreamViewport text="a longer thought" streaming />);
  expect(viewport.scrollTop).toBe(62);
  expect(viewport.style.maskImage).toContain(
    "black 28px, black calc(100% - 0px)",
  );
  expect(geometry.animate).toHaveBeenCalledWith(
    [{ transform: "translateY(62px)" }, { transform: "translateY(0)" }],
    { duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
  );
  expect(geometry.scrollHeight).not.toHaveBeenCalled();
});

it("pauses on manual scroll up and resumes within eight pixels of the bottom", () => {
  const geometry = layout();
  geometry.resize(260);
  const { rerender } = render(
    <ThinkingStreamViewport text="start" streaming />,
  );
  const viewport = geometry.viewport();
  expect(viewport.scrollTop).toBe(92);
  viewport.scrollTop = 11;
  fireEvent.scroll(viewport);
  expect(viewport.style.maskImage).toContain(
    "black 11px, black calc(100% - 28px)",
  );
  geometry.resize(290);
  rerender(<ThinkingStreamViewport text="start and more" streaming />);
  expect(viewport.scrollTop).toBe(11);
  expect(geometry.animate).not.toHaveBeenCalled();
  viewport.scrollTop = 115;
  fireEvent.scroll(viewport);
  geometry.resize(310);
  rerender(<ThinkingStreamViewport text="start and more again" streaming />);
  expect(viewport.scrollTop).toBe(142);
  expect(geometry.animate).toHaveBeenCalledOnce();
});

it("opens at the live tail again and skips WAAPI when reduced motion is requested", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const geometry = layout();
  geometry.resize(240);
  const { rerender } = render(
    <ThinkingBlock defaultOpen streaming text="reasoning" />,
  );
  const toggle = screen.getByRole("button", { name: "思考中" });
  const viewport = geometry.viewport();
  viewport.scrollTop = 0;
  fireEvent.scroll(viewport);
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("region")).not.toBeInTheDocument();
  geometry.resize(300);
  rerender(<ThinkingBlock defaultOpen streaming text="reasoning expanded" />);
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(viewport.scrollTop).toBe(132);
  geometry.resize(320);
  rerender(
    <ThinkingBlock defaultOpen streaming text="reasoning expanded again" />,
  );
  expect(viewport.scrollTop).toBe(152);
  expect(geometry.animate).not.toHaveBeenCalled();
});

it("supports controlled disclosure and the headerless variant", () => {
  const changed = vi.fn();
  const { rerender } = render(
    <ThinkingBlock open={false} onOpenChange={changed} text="reasoning" />,
  );
  const toggle = screen.getByRole("button", { name: "思考过程" });
  fireEvent.click(toggle);
  expect(changed).toHaveBeenCalledWith(true);
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  rerender(<ThinkingBlock open onOpenChange={changed} text="reasoning" />);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("region")).toHaveTextContent("reasoning");
  rerender(
    <ThinkingBlock
      hideHeader
      open={false}
      text="standalone"
      renderContent={(text) => <strong>{text}</strong>}
    />,
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByRole("region")).toContainElement(
    screen.getByText("standalone", { selector: "strong" }),
  );
});

it("recalculates the mask and live position when content reflows", () => {
  const geometry = layout();
  let resize: () => void = () => {};
  class ResizeObserverMock {
    constructor(callback: () => void) {
      resize = callback;
    }
    observe = vi.fn();
    disconnect = vi.fn();
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  render(<ThinkingStreamViewport text="reasoning" streaming />);
  const viewport = geometry.viewport();
  geometry.resize(232);
  act(resize);
  expect(viewport.scrollTop).toBe(64);
  expect(viewport.style.maskImage).toContain(
    "black 28px, black calc(100% - 0px)",
  );
});

it("remeasures on stream changes without remeasuring an identical render", () => {
  const measure = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect");
  const { rerender } = render(
    <ThinkingStreamViewport text="first" streaming />,
  );
  const stream = screen.getByRole("region").firstElementChild;
  expect(measure.mock.contexts).toContain(stream);
  measure.mockClear();
  rerender(<ThinkingStreamViewport text="first" streaming />);
  expect(measure.mock.contexts).not.toContain(stream);
  rerender(<ThinkingStreamViewport text="second" streaming />);
  expect(measure.mock.contexts).toContain(stream);
});

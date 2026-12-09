import "@testing-library/jest-dom/vitest";
import { CanvasNodeMenu } from "@/components/canvas/canvas-node-menu";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

function setup(position = { x: 10, y: 20 }, rightInset = 0) {
  const items = [
    {
      id: "image-generator",
      label: "图片生成",
      icon: <span data-testid="image-icon" />,
      onSelect: vi.fn(),
    },
    { id: "video-generator", label: "视频生成", onSelect: vi.fn() },
    {
      id: "plugin",
      label: "插件节点",
      iconSrc: "/plugin.svg",
      onSelect: vi.fn(),
    },
  ];
  const onClose = vi.fn();
  const onCanvasEvent = vi.fn();
  render(
    <div
      onKeyDown={onCanvasEvent}
      onPointerDown={onCanvasEvent}
      onWheel={onCanvasEvent}
    >
      <CanvasNodeMenu {...{ items, position, rightInset, onClose }} />
      <button type="button">画布</button>
    </div>,
  );
  const menu = screen.getByRole("menu", { name: "添加节点" });
  return { menu, items, onClose, onCanvasEvent };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("renders the title and built-in and plugin items with their icons", () => {
  const { menu, items } = setup();
  const options = within(menu).getAllByRole("menuitem");
  expect(options.map((option) => option.textContent)).toEqual(
    items.map(({ label }) => label),
  );
  const image = within(menu).getByRole("menuitem", { name: "图片生成" });
  const plugin = within(menu).getByRole("menuitem", { name: "插件节点" });
  expect(within(image).getByTestId("image-icon")).toBeInTheDocument();
  expect(plugin.querySelector("img")).toHaveAttribute("src", "/plugin.svg");
  fireEvent.click(plugin);
  expect(items[2]?.onSelect).toHaveBeenCalledOnce();
});

it("focuses the menu, wraps arrows, jumps to either end and activates with Enter or Space", () => {
  const { menu, items, onClose, onCanvasEvent } = setup();
  const activeItem = () =>
    document.getElementById(menu.getAttribute("aria-activedescendant") ?? "");
  const press = (key: string) => fireEvent.keyDown(menu, { key });
  expect(menu).toHaveFocus();
  expect(activeItem()).toHaveTextContent("图片生成");
  press("ArrowUp");
  expect(activeItem()).toHaveTextContent("插件节点");
  press("ArrowDown");
  expect(activeItem()).toHaveTextContent("图片生成");
  press("ArrowDown");
  expect(activeItem()).toHaveTextContent("视频生成");
  press("Enter");
  expect(items[1]?.onSelect).toHaveBeenCalledOnce();
  press("Home");
  expect(activeItem()).toHaveTextContent("图片生成");
  press("End");
  expect(activeItem()).toHaveTextContent("插件节点");
  press(" ");
  expect(items[2]?.onSelect).toHaveBeenCalledOnce();
  press("Delete");
  press("Escape");
  expect(onClose).toHaveBeenCalledOnce();
  expect(onCanvasEvent).not.toHaveBeenCalled();
});

it("keeps pointer and wheel events inside the menu and closes on outside pointer or window blur", () => {
  const { menu, onClose, onCanvasEvent } = setup();
  fireEvent.pointerDown(
    within(menu).getByRole("menuitem", { name: "图片生成" }),
  );
  fireEvent.wheel(menu);
  expect(onCanvasEvent).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.pointerDown(screen.getByRole("button", { name: "画布" }));
  expect(onClose).toHaveBeenCalledOnce();
  fireEvent.blur(window);
  expect(onClose).toHaveBeenCalledTimes(2);
});

it.each([0, 400])(
  "keeps the whole menu within the bottom and right edges with inset %s",
  (rightInset) => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        return this.getAttribute("role") === "menu"
          ? new DOMRect(0, 0, 200, 144)
          : new DOMRect(
              0,
              0,
              1000 - Number.parseInt(this.style.right, 10),
              600,
            );
      },
    );
    const { menu } = setup({ x: 990 - rightInset, y: 595 }, rightInset);
    expect(menu).toHaveStyle({ left: `${800 - rightInset}px`, top: "456px" });
    expect(menu.parentElement).toHaveStyle({ right: `${rightInset}px` });
  },
);

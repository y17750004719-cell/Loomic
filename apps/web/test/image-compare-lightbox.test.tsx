import "@testing-library/jest-dom/vitest";
import { ImageCompareLightbox } from "@/components/chat/image-compare-lightbox";
import { assetDownloadUrl } from "@/lib/local-media-url";
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const pair = {
  before: {
    assetId: "source",
    src: "/source.webp",
    label: "原图",
    mimeType: "image/webp",
  },
  after: {
    assetId: "result",
    src: "/result.png",
    label: "高清结果",
  },
};

beforeEach(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

function open() {
  const onClose = vi.fn();
  function Example() {
    const [visible, setVisible] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setVisible(true)}>
          打开对比
        </button>
        {visible && (
          <ImageCompareLightbox
            {...pair}
            onClose={() => {
              onClose();
              setVisible(false);
            }}
          />
        )}
      </>
    );
  }
  render(<Example />);
  const trigger = screen.getByRole("button", { name: "打开对比" });
  trigger.focus();
  fireEvent.click(trigger);
  return {
    trigger,
    onClose,
    dialog: screen.getByRole("dialog", { name: "图片对比查看器" }),
  };
}

it("labels each layer and fits portrait images with resolution information", () => {
  const { dialog } = open();
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(dialog.parentElement).toBe(document.body);
  expect(screen.getByRole("heading")).toHaveTextContent(/原图\s*vs\s*高清结果/);
  const original = screen.getByRole("img", { name: "原图" });
  const result = screen.getByRole("img", { name: "高清结果" });
  for (const [image, width, height] of [
    [original, 1024, 1536],
    [result, 2048, 3072],
  ] as const) {
    Object.defineProperties(image, {
      naturalWidth: { value: width },
      naturalHeight: { value: height },
    });
    fireEvent.load(image);
    expect(image).toHaveClass("object-contain");
    const label = image.getAttribute("alt") ?? "";
    expect(image.parentElement?.parentElement).toHaveTextContent(label);
    expect(image.parentElement).not.toHaveTextContent(label);
  }
  expect(screen.getByText("1024×1536 → 2048×3072")).toBeVisible();
  expect(original.closest('[data-slot="compare-slider"]')).toHaveStyle({
    aspectRatio: String(2 / 3),
  });
});

it("swaps the title, layers, angles and download targets using the button and S", () => {
  const { dialog } = open();
  const before = dialog.querySelector('[data-side="before"] img');
  const after = dialog.querySelector('[data-side="after"] img');
  const swap = screen.getByRole("button", { name: "左右互换" });
  fireEvent.click(swap);
  expect(screen.getByRole("heading")).toHaveTextContent(/高清结果\s*vs\s*原图/);
  expect(dialog.querySelector('[data-side="before"]')).toHaveTextContent(
    "高清结果",
  );
  expect(dialog.querySelector('[data-side="after"]')).toHaveTextContent("原图");
  expect(dialog.querySelector('[data-side="before"] img')).toBe(before);
  expect(dialog.querySelector('[data-side="after"] img')).toBe(after);
  expect(screen.getByRole("link", { name: "下载左图" })).toHaveAttribute(
    "href",
    assetDownloadUrl("result"),
  );
  fireEvent.keyDown(swap, { key: "S" });
  expect(screen.getByRole("heading")).toHaveTextContent(/原图\s*vs\s*高清结果/);
  const download = screen.getByRole("link", { name: "下载左图" });
  expect(download).toHaveAttribute("href", assetDownloadUrl("source"));
  expect(download).toHaveAttribute("download", "原图.webp");
  const click = vi.fn((event: Event) => event.preventDefault());
  download.addEventListener("click", click);
  fireEvent.click(download);
  expect(click).toHaveBeenCalledOnce();
  expect(screen.getByRole("link", { name: "下载右图" })).toHaveAttribute(
    "href",
    assetDownloadUrl("result"),
  );
});

it.each([
  [1, 1280, 0.25],
  [1280, 1, 4],
])("keeps a usable slider for a %s×%s image", (width, height, aspectRatio) => {
  open();
  const original = screen.getByRole("img", { name: "原图" });
  Object.defineProperties(original, {
    naturalWidth: { value: width },
    naturalHeight: { value: height },
  });
  fireEvent.load(original);
  const slider = original.closest('[data-slot="compare-slider"]');
  expect(slider).toHaveStyle({ aspectRatio: String(aspectRatio) });
  expect(slider).toHaveClass("min-h-40", "min-w-40");
});

it("holds focus through a drag, supports keyboard adjustment and stops canvas keys", () => {
  const { dialog } = open();
  const slider = screen.getByRole("slider");
  const frame = slider.closest<HTMLElement>('[data-slot="compare-slider"]');
  if (!frame) throw new Error("Missing slider frame");
  frame.getBoundingClientRect = () => new DOMRect(100, 0, 200, 150);
  for (const [type, clientX] of [
    ["pointerdown", 125],
    ["pointermove", 150],
    ["pointerup", 150],
  ] as const) {
    fireEvent(
      frame,
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX }),
    );
  }
  expect(slider).toHaveFocus();
  expect(slider).toHaveAttribute("aria-valuenow", "25");
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  expect(slider).toHaveAttribute("aria-valuenow", "24");
  fireEvent.keyDown(slider, { key: "ArrowRight", shiftKey: true });
  expect(slider).toHaveAttribute("aria-valuenow", "34");
  fireEvent.keyDown(slider, { key: "S" });
  expect(screen.getByRole("heading")).toHaveTextContent(/高清结果\s*vs\s*原图/);
  fireEvent.keyDown(document.body, { key: "s", repeat: true });
  expect(screen.getByRole("heading")).toHaveTextContent(/高清结果\s*vs\s*原图/);

  const canvasKey = vi.fn();
  document.addEventListener("keydown", canvasKey);
  window.addEventListener("keydown", canvasKey);
  try {
    for (const target of [document.body, dialog, slider]) {
      fireEvent.keyDown(target, { key: "Delete" });
      fireEvent.keyDown(target, { key: "Backspace" });
      fireEvent.keyDown(target, { key: "d", metaKey: true });
    }
    expect(canvasKey).not.toHaveBeenCalled();
  } finally {
    document.removeEventListener("keydown", canvasKey);
    window.removeEventListener("keydown", canvasKey);
  }
});

function compareFrame() {
  const { dialog } = open();
  const handle = screen.getByRole("slider");
  const frame = handle.closest<HTMLElement>('[data-slot="compare-slider"]');
  if (!frame) throw new Error("Missing compare frame");
  frame.getBoundingClientRect = () => new DOMRect(100, 0, 200, 150);
  fireEvent(window, new Event("resize"));
  return { dialog, frame, handle };
}

function expectView(scale: number, x = 0, y = 0) {
  const images = screen.getAllByRole("img");
  expect(images).toHaveLength(2);
  for (const image of images) {
    expect(image.parentElement).toHaveStyle({
      transform: `translate3d(${x}px, ${y}px, 0) scale(${scale})`,
      transformOrigin: "center center",
    });
  }
  expect(
    screen.getByRole("button", { name: "重置对比缩放" }),
  ).toHaveTextContent(`${Math.round(scale * 100)}%`);
}

it("zooms via toolbar and unmodified keys and uses the highest fitted pixel ratio", () => {
  vi.stubGlobal("devicePixelRatio", 2);
  const { handle } = compareFrame();
  const shrink = screen.getByRole("button", { name: "缩小对比视图" });
  const magnify = screen.getByRole("button", { name: "放大对比视图" });
  const reset = screen.getByRole("button", { name: "重置对比缩放" });
  const inspect = screen.getByRole("button", { name: "1:1 原始像素对比" });
  expect(shrink).toBeDisabled();
  fireEvent.click(magnify);
  expectView(1.25);
  fireEvent.click(shrink);
  expectView(1);

  fireEvent.click(inspect);
  expectView(2);
  fireEvent.click(reset);
  expectView(1);
  for (const [label, width, height] of [
    ["原图", 400, 300],
    ["高清结果", 3600, 2700],
  ] as const) {
    const image = screen.getByRole("img", { name: label });
    Object.defineProperties(image, {
      naturalWidth: { value: width },
      naturalHeight: { value: height },
    });
    fireEvent.load(image);
  }
  fireEvent.click(inspect);
  expectView(9);
  expect(magnify).toBeDisabled();
  fireEvent.click(reset);
  expectView(1);

  for (const [key, scale] of [
    ["+", 1.25],
    ["=", 1.5625],
    ["-", 1.25],
    ["0", 1],
  ] as const) {
    expect(fireEvent.keyDown(handle, { key })).toBe(false);
    expectView(scale);
  }
  for (const modifier of ["metaKey", "ctrlKey", "altKey"]) {
    for (const key of ["+", "=", "-", "0"]) {
      expect(fireEvent.keyDown(handle, { key, [modifier]: true })).toBe(true);
    }
  }
  expectView(1);
});

it("cancels wheel scrolling only in the frame and zooms around the cursor with clamped bounds", () => {
  const { dialog, frame } = compareFrame();
  expect(fireEvent.wheel(dialog, { deltaY: -100 })).toBe(true);
  expectView(1);
  expect(
    fireEvent.wheel(frame, {
      deltaY: -Math.log(2) / 0.002,
      clientX: 250,
      clientY: 100,
    }),
  ).toBe(false);
  expectView(2, -50, -25);
  fireEvent.wheel(frame, {
    ctrlKey: true,
    deltaY: -Math.log(2) / 0.01,
    clientX: 250,
    clientY: 100,
  });
  expectView(4, -150, -75);
  fireEvent.wheel(frame, { deltaY: -10000, clientX: 300, clientY: 150 });
  expectView(8, -400, -225);
  fireEvent.wheel(frame, { deltaY: 10000 });
  expectView(1);
});

it("pans both images behind fixed clipping and keeps the splitter, swap and reset independent", () => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  const { dialog, frame, handle } = compareFrame();
  const capture = vi.fn();
  Object.assign(frame, { setPointerCapture: capture });
  const image = screen.getByRole("img", { name: "原图" });
  const hit = handle.querySelector('[data-slot="compare-slider-handle-hit"]');
  if (!hit) throw new Error("Missing splitter hit area");
  const canvasKey = vi.fn();
  document.addEventListener("keydown", canvasKey);
  try {
    expect(fireEvent.pointerDown(image, { button: 1, clientX: 125 })).toBe(
      false,
    );
    fireEvent.pointerMove(frame, { clientX: 200, clientY: 50 });
    fireEvent.pointerUp(frame, { button: 1 });
    expectView(1);
    expect(handle).toHaveAttribute("aria-valuenow", "50");

    fireEvent.click(screen.getByRole("button", { name: "1:1 原始像素对比" }));
    fireEvent.pointerDown(image, { clientX: 125, clientY: 60 });
    expect(frame).toHaveClass("cursor-grabbing");
    expect(handle).toHaveFocus();
    fireEvent.keyDown(handle, { key: "Delete" });
    fireEvent.pointerMove(frame, { clientX: 145, clientY: 70 });
    expectView(2, 20, 10);
    fireEvent.pointerMove(frame, { clientX: 800, clientY: -100 });
    fireEvent.pointerCancel(frame);
    fireEvent.pointerMove(frame, { clientX: 125, clientY: 60 });
    expect(frame).toHaveClass("cursor-grab");
    expectView(2, 100, -75);
    expect(handle).toHaveAttribute("aria-valuenow", "50");

    fireEvent.pointerDown(hit, { clientX: 210 });
    fireEvent.pointerMove(frame, { clientX: 260 });
    fireEvent.pointerUp(frame);
    expect(handle).toHaveFocus();
    expect(handle).toHaveAttribute("aria-valuenow", "80");
    expect(dialog.querySelector('[data-side="before"]')).toHaveStyle({
      clipPath: "inset(0 20% 0 0)",
    });
    expect(dialog.querySelector('[data-side="after"]')).toHaveStyle({
      clipPath: "inset(0 0 0 80%)",
    });
    expectView(2, 100, -75);

    fireEvent.keyDown(handle, { key: "S" });
    expect(screen.getByRole("heading")).toHaveTextContent(
      /高清结果\s*vs\s*原图/,
    );
    expectView(2, 100, -75);
    fireEvent.keyDown(handle, { key: "0" });
    expectView(1);
    expect(capture).toHaveBeenCalledTimes(3);
    expect(canvasKey).not.toHaveBeenCalled();
  } finally {
    document.removeEventListener("keydown", canvasKey);
  }
});

it("double-clicks the image around its cursor and ignores a double-click on the splitter", () => {
  const { frame, handle } = compareFrame();
  fireEvent.doubleClick(frame, { clientX: 175, clientY: 125 });
  expectView(2, 25, -50);
  const hit = handle.querySelector('[data-slot="compare-slider-handle-hit"]');
  if (!hit) throw new Error("Missing splitter hit area");
  fireEvent.doubleClick(hit, { clientX: 200, clientY: 125 });
  expectView(2, 25, -50);
  fireEvent.doubleClick(frame, { clientX: 175, clientY: 125 });
  expectView(1);
});

it("resets the comparison and keeps keyboard actions in the top pixel viewer", () => {
  const { dialog, onClose } = open();
  const slider = screen.getByRole("slider");
  fireEvent.keyDown(slider, { key: "End" });
  fireEvent.click(screen.getByRole("button", { name: "重置 50%" }));
  expect(slider).toHaveAttribute("aria-valuenow", "50");

  fireEvent.click(screen.getByRole("button", { name: "左右互换" }));
  const inspect = screen.getByRole("button", { name: "查看左图" });
  fireEvent.click(inspect);
  const viewer = screen.getByRole("dialog", { name: "Image viewer" });
  const image = within(viewer).getByRole("img", { name: "高清结果" });
  expect(image).toHaveAttribute("src", pair.after.src);
  expect(within(viewer).getByTitle("关闭 (Esc)")).toHaveFocus();
  expect(
    within(viewer).getByRole("button", { name: "Close image viewer" }),
  ).toHaveAttribute("tabindex", "-1");
  expect(within(viewer).getByRole("button", { name: /1:1/ })).toBeEnabled();
  fireEvent.click(image);
  const canvasKey = vi.fn();
  document.addEventListener("keydown", canvasKey);
  const laterCapture = vi.fn();
  window.addEventListener("keydown", laterCapture, true);
  try {
    fireEvent.keyDown(image, { key: "+" });
    expect(within(viewer).getByText("125%")).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "-" });
    expect(within(viewer).getByText("100%")).toBeInTheDocument();
    fireEvent.keyDown(image, { key: "r" });
    expect(image.style.transform).toContain("rotate(90deg)");
    fireEvent.keyDown(image, { key: "Delete" });
    fireEvent.keyDown(document.body, { key: "Backspace" });
    laterCapture.mockClear();
    const escapeKey = createEvent.keyDown(document.body, { key: "Escape" });
    fireEvent(document.body, escapeKey);
    expect(escapeKey.defaultPrevented).toBe(true);
    expect(laterCapture).not.toHaveBeenCalled();
  } finally {
    document.removeEventListener("keydown", canvasKey);
    window.removeEventListener("keydown", laterCapture, true);
  }
  expect(canvasKey).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(viewer).not.toBeInTheDocument();
  expect(dialog).toBeInTheDocument();
  expect(inspect).toHaveFocus();
});

it.each(["Escape", "关闭对比查看器", "点击遮罩关闭"])(
  "closes via %s and restores focus",
  (intent) => {
    const { dialog, onClose, trigger } = open();
    const shortcut = vi.fn();
    window.addEventListener("keydown", shortcut, { once: true });
    if (intent === "Escape")
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: intent });
    else fireEvent.click(within(dialog).getByRole("button", { name: intent }));
    window.removeEventListener("keydown", shortcut);
    expect(shortcut).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
    expect(dialog).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  },
);

it("shows a load error only on the failed side and leaves the other side available", () => {
  const { dialog } = open();
  fireEvent.error(screen.getByRole("img", { name: "原图" }));
  expect(dialog.querySelector('[data-side="before"] output')).toHaveTextContent(
    "图片加载失败",
  );
  expect(screen.getByRole("button", { name: "查看左图" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "查看右图" })).toBeEnabled();
  expect(screen.getByRole("img", { name: "高清结果" })).toBeVisible();
  expect(screen.getByRole("button", { name: "关闭对比查看器" })).toBeEnabled();
});

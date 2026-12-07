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
    expect(image.parentElement).toHaveTextContent(
      image.getAttribute("alt") ?? "",
    );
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

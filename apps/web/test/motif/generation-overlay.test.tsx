import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
import { GenerationOverlay } from "@/components/ui/motif/generation-overlay";
import { waitFor } from "@testing-library/react";

it("shows a motion-safe spinner and keeps queued text for assistive technology", () => {
  render(
    <GenerationOverlay pending loadingLabel="生成状态" loadingText="排队中" />,
  );
  const status = screen.getByRole("status", { name: "生成状态" });
  expect(status).toHaveAttribute("aria-busy", "true");
  expect(screen.getByText("排队中")).toHaveClass("sr-only");
  expect(status.querySelector('[aria-hidden="true"]')).toHaveClass(
    "motion-safe:animate-spin",
    "border-t-foreground",
  );
});

it("reveals a cached image and leaves later quality upgrades visible", async () => {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(
    512,
  );
  const decoded = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: decoded,
  });
  const { container, rerender } = render(
    <GenerationOverlay pending seed="same" />,
  );
  const styles = Array.from(
    container.querySelectorAll(".motif-flow-spin"),
    (node) => node.getAttribute("style"),
  );
  expect(styles).toHaveLength(2);
  expect(container.querySelector("[inert]")).toBeInTheDocument();
  rerender(<GenerationOverlay pending seed="same" loadingLabel="图片生成中" />);
  expect(
    screen.getByRole("status", { name: "图片生成中" }),
  ).toBeInTheDocument();
  expect(
    Array.from(container.querySelectorAll(".motif-flow-spin"), (node) =>
      node.getAttribute("style"),
    ),
  ).toEqual(styles);
  rerender(
    <GenerationOverlay pending={false} seed="same" mediaSrc="/small.png">
      <img src="/small.png" alt="结果" />
    </GenerationOverlay>,
  );
  await waitFor(() =>
    expect(container.firstChild).toHaveAttribute("aria-busy", "false"),
  );
  expect(decoded).toHaveBeenCalledTimes(1);
  rerender(
    <GenerationOverlay pending={false} seed="same" mediaSrc="/large.png">
      <img src="/large.png" alt="结果" />
    </GenerationOverlay>,
  );
  expect(container.firstChild).toHaveAttribute("aria-busy", "false");
  expect(decoded).toHaveBeenCalledTimes(1);
  Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
});

it("keeps the retry slot accessible when reveal fails", () => {
  const { rerender } = render(<GenerationOverlay pending />);
  rerender(
    <GenerationOverlay
      pending={false}
      mediaSrc="/failure.png"
      failureLabel="图像加载失败"
      overlay={<button type="button">重试</button>}
    >
      <img src="/failure.png" alt="结果" />
    </GenerationOverlay>,
  );
  fireEvent.error(screen.getByAltText("结果"));
  expect(screen.getByRole("alert")).toHaveTextContent("图像加载失败");
  expect(screen.getByRole("button", { name: "重试" })).toBeEnabled();
});

it.each([false, true])(
  "clears a pending reveal on idle or failure (failed: %s)",
  (failed) => {
    const button = <button type="button">上传新图片</button>;
    const { container, rerender } = render(
      <GenerationOverlay pending loadingLabel="生成中">
        {button}
      </GenerationOverlay>,
    );
    expect(container.firstChild).toHaveAttribute("aria-busy", "true");
    expect(container.querySelector("[inert]")).toContainElement(
      screen.getByText("上传新图片"),
    );
    rerender(
      <GenerationOverlay pending={false} failed={failed} loadingLabel="生成中">
        {button}
      </GenerationOverlay>,
    );
    expect(container.firstChild).toHaveAttribute("aria-busy", "false");
    expect(container.querySelector("[inert]")).toBeNull();
    expect(
      screen.queryByRole("status", { name: "生成中" }),
    ).not.toBeInTheDocument();
    rerender(
      <GenerationOverlay pending={false} mediaSrc="/later.png">
        {button}
      </GenerationOverlay>,
    );
    expect(container.firstChild).toHaveAttribute("aria-busy", "false");
    expect(screen.getByRole("button", { name: "上传新图片" })).toBeEnabled();
  },
);

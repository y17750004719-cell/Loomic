import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
import {
  VideoPreview,
  formatVideoPreviewTime,
} from "@/components/ui/motif/video-preview";

it("isolates seeking, resets for a new src and releases the offscreen probe", () => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  const load = vi
    .spyOn(HTMLMediaElement.prototype, "load")
    .mockImplementation(() => {});
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  const createElement = document.createElement.bind(document);
  const probes: HTMLVideoElement[] = [];
  vi.spyOn(document, "createElement").mockImplementation((name, options) => {
    const element = createElement(name, options);
    if (element instanceof HTMLVideoElement) probes.push(element);
    return element;
  });
  const canvasDown = vi.fn();
  const canvasClick = vi.fn();
  function preview(src: string, selected = false) {
    return (
      // biome-ignore lint/a11y/useKeyWithClickEvents: observes bubbling to the simulated canvas.
      <div onPointerDown={canvasDown} onClick={canvasClick}>
        <VideoPreview src={src} selected={selected} />
      </div>
    );
  }
  const { container, rerender } = render(preview("/clip.mp4", true));
  const video = container.querySelector("video");
  if (!video) throw new Error("Expected player");
  const probe = probes.find((element) => element !== video);
  if (!probe) throw new Error("Expected probe");
  Object.defineProperty(video, "duration", { value: 12 });
  Object.defineProperty(probe, "duration", { value: 12 });
  fireEvent.loadedMetadata(video);
  fireEvent.loadedMetadata(probe);
  for (let index = 0; index < 6; index++) fireEvent.seeked(probe);
  expect(drawImage).toHaveBeenCalledTimes(6);
  expect(load).toHaveBeenCalledTimes(1);
  expect(probe).not.toHaveAttribute("src");
  const strip = screen.getByRole("slider", { name: "视频进度" });
  const controls = strip.parentElement;
  if (!controls) throw new Error("Expected controls");
  fireEvent.pointerDown(controls);
  fireEvent.click(controls);
  expect(canvasDown).not.toHaveBeenCalled();
  expect(canvasClick).not.toHaveBeenCalled();
  vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 100, 40),
  );
  fireEvent.pointerDown(strip, { button: 0, clientX: 25 });
  fireEvent.pointerMove(strip, { clientX: 50 });
  fireEvent.pointerUp(strip);
  expect(video.currentTime).toBe(6);
  expect(canvasDown).not.toHaveBeenCalled();
  fireEvent.keyDown(strip, { key: "ArrowRight", shiftKey: true });
  expect(video.currentTime).toBe(11);
  expect(formatVideoPreviewTime(61.39)).toBe("1:01.3");
  rerender(preview("/clip.mp4"));
  expect(controls).toHaveClass("hidden");
  expect(strip).toBeInTheDocument();
  const surface = video.parentElement;
  if (!surface) throw new Error("Expected video surface");
  fireEvent.pointerOver(surface);
  expect(controls).toHaveClass("flex");
  fireEvent.pointerOut(surface);
  expect(controls).toHaveClass("hidden");
  rerender(preview("/clip.mp4", true));
  expect(screen.getByRole("slider")).toBe(strip);
  expect(probes).toHaveLength(2);
  expect(drawImage).toHaveBeenCalledTimes(6);
  rerender(preview("/another.mp4", true));
  expect(probes).toHaveLength(4);
  expect(screen.getByRole("slider")).toHaveAttribute("aria-valuenow", "0");
});

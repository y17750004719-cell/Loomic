import "@testing-library/jest-dom/vitest";
import {
  GenerateButton,
  GeneratorComposer,
} from "@/components/canvas/generator-composer";
import { SelectionToolbar } from "@/components/workflow/nodes/selection-toolbar";
import { getWorkflowNodeBlockingState } from "@/components/workflow/utils/node-blocking";
import { defaultSelectionTools } from "@/components/workflow/utils/selection-tools";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(cleanup);

it.each([
  { status: "idle", uploading: false, pending: false, blocked: false },
  { status: "succeeded", uploading: false, pending: false, blocked: false },
  { status: "failed", uploading: false, pending: false, blocked: false },
  { status: "queued", uploading: false, pending: false, blocked: true },
  { status: "running", uploading: false, pending: false, blocked: true },
  { status: "idle", uploading: true, pending: false, blocked: true },
  { status: "idle", uploading: false, pending: true, blocked: true },
])("shares node blocking state: $status/$uploading/$pending", (input) => {
  expect(
    getWorkflowNodeBlockingState(
      { status: input.status as never, uploading: input.uploading },
      input.pending,
    ).blocked,
  ).toBe(input.blocked);
});

function toolbars(
  data: {
    status: "idle" | "queued" | "running" | "succeeded" | "failed";
    uploading: boolean;
  },
  pendingConnection = false,
  busy = false,
  parentKeyDown = vi.fn(),
  parentWheel = vi.fn(),
) {
  const { blocked } = getWorkflowNodeBlockingState(data, pendingConnection);
  return (
    <>
      <div
        data-testid="event-parent"
        onKeyDown={parentKeyDown}
        onWheel={parentWheel}
      >
        <SelectionToolbar
          x={-12}
          top={100}
          assetId="fixture"
          video={false}
          preference={defaultSelectionTools}
          onSelectOutput={vi.fn()}
          onCrop={vi.fn()}
          onAction={vi.fn()}
          onSettings={vi.fn()}
          blocked={blocked}
          busy={busy}
          disabledActions={new Set(["erase"])}
        />
      </div>
      <GeneratorComposer
        position={{ x: -12, y: 180 }}
        loading={false}
        uploading={false}
        blocked={blocked}
        prompt="prompt"
        onPromptChange={vi.fn()}
        onGenerate={vi.fn()}
        references={null}
      >
        <GenerateButton
          label="启动"
          run={vi.fn()}
          disabled={blocked}
          loading={false}
        />
      </GeneratorComposer>
    </>
  );
}

it("anchors both toolbars to the same node center beyond the left edge", () => {
  const { container } = render(toolbars({ status: "idle", uploading: false }));
  const toolbar = screen.getByRole("toolbar", { name: "图片工具" });
  const composer = container.querySelector("[data-generator-composer]");

  for (const control of [toolbar, composer]) {
    expect(control).toHaveStyle({
      left: "-12px",
      transform: "translateX(-50%)",
    });
  }
  expect(toolbar).toHaveStyle({ top: "50px" });
  expect(composer).toHaveStyle({ top: "180px" });
});

it("keeps top and bottom controls blocked and stops download and canvas events", () => {
  const parentKeyDown = vi.fn();
  const parentWheel = vi.fn();
  const { container } = render(
    toolbars(
      { status: "running", uploading: false },
      false,
      false,
      parentKeyDown,
      parentWheel,
    ),
  );
  const parent = screen.getByTestId("event-parent");

  for (const label of ["裁剪", "抠图", "擦除", "重绘", "图片工具设置", "启动"])
    expect(screen.getByRole("button", { name: label })).toBeDisabled();
  const download = screen.getByRole("link", { name: "下载图片" });
  expect(download).toHaveAttribute("aria-disabled", "true");
  expect(fireEvent.click(download)).toBe(false);

  const toolbar = screen.getByRole("toolbar", { name: "图片工具" });
  expect(toolbar).toHaveClass("nopan");
  act(() => {
    fireEvent.keyDown(toolbar, { key: "Backspace" });
    fireEvent.wheel(toolbar);
  });
  expect(parentKeyDown).not.toHaveBeenCalled();
  expect(parentWheel).not.toHaveBeenCalled();
  expect(container).toBeInTheDocument();
});

it("blocks actions while preparation is in progress but leaves downloads available", () => {
  render(toolbars({ status: "idle", uploading: false }, false, true));
  expect(screen.getByRole("button", { name: "裁剪" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "擦除" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "重绘" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "图片工具设置" })).toBeDisabled();
  expect(screen.getByRole("link", { name: "下载图片" })).not.toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

it("disables blocked actions in the overflow menu", async () => {
  render(
    <SelectionToolbar
      x={100}
      top={100}
      assetId="fixture"
      video={false}
      preference={{ pinned: ["crop"], showNames: false }}
      onSelectOutput={vi.fn()}
      onCrop={vi.fn()}
      onAction={vi.fn()}
      onSettings={vi.fn()}
      disabledActions={new Set(["erase"])}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "更多工具" }));
  expect(await screen.findByRole("menuitem", { name: "擦除" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(screen.getByRole("menuitem", { name: "重绘" })).not.toBeDisabled();
});

it("disables the overflow trigger and video controls when blocked", () => {
  const selectOutput = vi.fn();
  render(
    <SelectionToolbar
      x={100}
      top={100}
      assetId="fixture"
      video
      preference={defaultSelectionTools}
      outputs={[
        {
          id: "first",
          assetId: "first-video",
          width: 640,
          height: 360,
          mimeType: "video/mp4",
          createdAt: "2026-11-25T00:00:00Z",
          jobId: "first-job",
        },
        {
          id: "second",
          assetId: "second-video",
          width: 640,
          height: 360,
          mimeType: "video/mp4",
          createdAt: "2026-11-25T00:00:00Z",
          jobId: "second-job",
        },
      ]}
      currentOutputId="first"
      onSelectOutput={selectOutput}
      onAction={vi.fn()}
      onSettings={vi.fn()}
      blocked
    />,
  );
  const select = screen.getByRole("button", { name: "选择第 2 个生成结果" });
  expect(select).toBeDisabled();
  fireEvent.click(select);
  expect(selectOutput).not.toHaveBeenCalled();
  const download = screen.getByRole("link", { name: "下载视频" });
  expect(download).toHaveAttribute("aria-disabled", "true");
  expect(fireEvent.click(download)).toBe(false);
});

it("disables the overflow trigger during node blocking", () => {
  render(
    <SelectionToolbar
      x={100}
      top={100}
      assetId="fixture"
      video={false}
      preference={{ pinned: ["crop"], showNames: false }}
      onSelectOutput={vi.fn()}
      onAction={vi.fn()}
      onSettings={vi.fn()}
      blocked
    />,
  );
  expect(screen.getByRole("button", { name: "更多工具" })).toBeDisabled();
});

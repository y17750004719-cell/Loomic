// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { type ToolBlock, isToolReadonly } from "@loomic/shared";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToolBlockView } from "../src/components/chat/tool-block-view";

vi.mock("@loomic/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@loomic/shared")>();
  return { ...actual, isToolReadonly: vi.fn(actual.isToolReadonly) };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const command: ToolBlock = {
  type: "tool",
  toolCallId: "execute-1",
  toolName: "execute",
  status: "completed",
  input: { command: "pip install package" },
  outputSummary:
    "WARNING: Consider adding this directory to PATH.\n[Command succeeded with exit code 0]",
};

describe("compact tool calls", () => {
  it("shows an unconfirmed job result without a running spinner or success status", () => {
    render(
      <ToolBlockView
        block={{
          ...command,
          toolName: "generate_image",
          input: { prompt: "forest" },
          output: { jobStatus: "unconfirmed", jobPending: false },
          outputSummary: "暂未确认生成结果，同步已暂停，请刷新画布查看。",
        }}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("暂未确认生成结果");
    expect(
      screen.getByRole("button", { name: "生成图片：forest，结果待确认" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("图片生成中")).not.toBeInTheDocument();
  });

  it("reuses readonly checks for 100 blocks until their tool names change", () => {
    const blocks = Array.from({ length: 100 }, (_, index) => ({
      ...command,
      toolCallId: `read-${index}`,
      toolName: "read_file",
    }));
    const { rerender } = render(
      blocks.map((block) => (
        <ToolBlockView key={block.toolCallId} block={block} />
      )),
    );
    expect(isToolReadonly).toHaveBeenCalledTimes(100);
    rerender(
      blocks.map((block) => (
        <ToolBlockView
          key={block.toolCallId}
          block={{ ...block, status: "running" }}
        />
      )),
    );
    expect(isToolReadonly).toHaveBeenCalledTimes(100);
    rerender(
      blocks.map((block, index) => (
        <ToolBlockView
          key={block.toolCallId}
          block={{
            ...block,
            toolName: index === 0 ? "generate_image" : block.toolName,
          }}
        />
      )),
    );
    expect(isToolReadonly).toHaveBeenCalledTimes(101);
    expect(screen.getAllByText("只读")).toHaveLength(99);
  });

  it.each([
    "read_file",
    "project_search",
    "inspect_canvas",
    "list_images",
    "view_images",
  ])("labels %s as read-only", (toolName) => {
    render(<ToolBlockView block={{ ...command, toolName }} />);
    expect(screen.getByText("只读")).toBeInTheDocument();
  });

  it("does not label media generation as read-only", () => {
    render(
      <ToolBlockView block={{ ...command, toolName: "generate_image" }} />,
    );
    expect(screen.queryByText("只读")).not.toBeInTheDocument();
  });
  it("hides logs by default and toggles complete details with the keyboard", async () => {
    const user = userEvent.setup();
    const longCommand = `python script.py --prompt ${"x".repeat(300)}`;
    render(
      <ToolBlockView block={{ ...command, input: { command: longCommand } }} />,
    );

    const toggle = screen.getByRole("button", {
      name: `执行命令：${longCommand}，已完成`,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/WARNING/)).not.toBeInTheDocument();
    await user.tab();
    await user.keyboard("{Enter}");

    const details = screen.getByRole("region", { name: "Execute详情" });
    expect(toggle).toHaveAttribute("aria-controls", details.id);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(details).toHaveTextContent(longCommand);
    expect(details.querySelector("pre")?.textContent).toBe(
      command.outputSummary,
    );
    await user.keyboard(" ");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it.each([
    [
      "read_file",
      { file_path: "/workspace/reference.txt" },
      "读取文件：reference.txt",
    ],
    [
      "generate_image",
      { prompt: "a quiet\nforest" },
      "生成图片：a quiet forest",
    ],
    ["project_search", { query: "brand colors" }, "搜索项目：brand colors"],
    ["list_images", { query: "红色海报" }, "查找图片：红色海报"],
    [
      "view_images",
      { imageRefs: ["canvas:one", "asset:two"] },
      "查看图片：2 张",
    ],
    ["custom_tool", { command: { unexpected: true } }, "Custom Tool"],
  ])("summarizes %s from its input", (toolName, input, summary) => {
    render(<ToolBlockView block={{ ...command, toolName, input }} />);
    expect(
      screen.getByRole("button", { name: `${summary}，已完成` }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/WARNING/)).not.toBeInTheDocument();
  });

  it.each([
    { output: { error: "Connection refused" } },
    { output: { success: false } },
    { output: { exitCode: 1 } },
    { output: { exit_code: 2 } },
    { outputSummary: "[Command failed with exit code 1]" },
    { outputSummary: "处理失败：连接已断开" },
  ])(
    "marks failed results without treating warnings as failure: %j",
    (result) => {
      render(<ToolBlockView block={{ ...command, ...result }} />);
      expect(
        screen.getByRole("button", {
          name: "执行命令：pip install package，失败",
        }),
      ).toHaveAttribute("aria-expanded", "false");
    },
  );

  it("keeps an open call expanded as its running result completes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ToolBlockView
        block={{ ...command, status: "running", outputSummary: undefined }}
      />,
    );
    await user.click(
      screen.getByRole("button", {
        name: "执行命令：pip install package，运行中",
      }),
    );
    rerender(
      <ToolBlockView
        block={{
          ...command,
          output: { stdout: "Installed package", exitCode: 0 },
        }}
      />,
    );
    expect(
      screen.getByRole("button", {
        name: "执行命令：pip install package，已完成",
      }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region")).toHaveTextContent("Installed package");
  });

  it("allows summary-only results to expand and disables empty calls", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ToolBlockView block={{ ...command, input: undefined }} />,
    );
    await user.click(screen.getByRole("button", { name: "执行命令，已完成" }));
    expect(screen.getByRole("region")).toHaveTextContent(/Command succeeded/);
    rerender(
      <ToolBlockView
        block={{
          type: "tool",
          toolCallId: "empty",
          toolName: "think",
          status: "completed",
        }}
      />,
    );
    expect(screen.getByRole("button")).toBeDisabled();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it("preserves generated images while opening their details inline", async () => {
    const user = userEvent.setup();
    render(
      <ToolBlockView
        block={{
          type: "tool",
          toolCallId: "image",
          toolName: "generate_image",
          status: "completed",
          artifacts: [
            {
              type: "image",
              url: "https://example.com/generated.png",
              title: "Forest",
              mimeType: "image/png",
              width: 2048,
              height: 2048,
            },
          ],
        }}
      />,
    );
    expect(screen.getByRole("img", { name: "Forest" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "View Forest" }));
    expect(
      screen.getByRole("region", { name: "生成图片详情" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "生成图片，已完成" }),
    ).toHaveAttribute("aria-expanded", "true");
  });
});

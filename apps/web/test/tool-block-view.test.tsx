// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import type { ToolBlock } from "@loomic/shared";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { ToolBlockView } from "../src/components/chat/tool-block-view";

afterEach(cleanup);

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

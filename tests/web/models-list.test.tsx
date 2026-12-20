// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ModelsList } from "@/components/models-list";

afterEach(cleanup);

describe("ModelsList", () => {
  it("shows how to add models when empty", () => {
    render(<ModelsList models={[]} />);
    expect(screen.getByText(/尚未配置模型/)).toHaveTextContent(
      "请拉取模型或在下方手动编辑。",
    );
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("groups unique model IDs using the shared categories", () => {
    render(
      <ModelsList
        models={[
          "gpt-4",
          "dall-e-3",
          "sora-turbo",
          "gpt-4-turbo",
          "nano-banana-2.1",
          "gpt-4",
        ]}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "对话模型 (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "图像模型 (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "视频模型 (1)" }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "对话模型" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(2);
    expect(
      within(screen.getByRole("list", { name: "图像模型" })).getByText(
        "nano-banana-2.1",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "视频模型" })).getByText(
        "sora-turbo",
      ),
    ).toBeInTheDocument();
  });

  it("hides empty categories and updates when models change", () => {
    const { rerender } = render(<ModelsList models={["gpt-4"]} />);
    expect(
      screen.queryByRole("list", { name: "图像模型" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("list", { name: "视频模型" }),
    ).not.toBeInTheDocument();
    rerender(<ModelsList models={["sd3-medium"]} />);
    expect(
      screen.queryByRole("list", { name: "对话模型" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "图像模型" })).toHaveTextContent(
      "sd3-medium",
    );
  });

  it("keeps mixed API models in unique categories with the expanded shared rules", () => {
    render(
      <ModelsList
        models={[
          "gpt-4",
          "dall-e-3",
          "seedream-4",
          "hailuo-02",
          "gpt-4",
          "dall-e-3",
          "hailuo-02",
        ]}
      />,
    );
    expect(
      within(screen.getByRole("list", { name: "对话模型" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(1);
    expect(
      within(screen.getByRole("list", { name: "图像模型" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(2);
    expect(
      within(screen.getByRole("list", { name: "视频模型" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(1);
    expect(screen.getAllByText("gpt-4")).toHaveLength(1);
    expect(screen.getAllByText("dall-e-3")).toHaveLength(1);
  });
});

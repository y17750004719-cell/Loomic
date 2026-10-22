// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { ChatMessage } from "../src/components/chat-message";

const userRole = "user" as const;
const assistantRole = "assistant" as const;

afterEach(cleanup);

describe("ChatMessage inline content", () => {
  it("renders text, skill, asset, and image in content block order", async () => {
    const { container } = render(
      <ChatMessage
        role={userRole}
        accessToken="token"
        contentBlocks={[
          { type: "text", text: "before " },
          {
            type: "mention",
            mentionType: "skill",
            id: "skill-1",
            label: "Colorize",
            slug: "colorize",
          },
          { type: "text", text: " after " },
          {
            type: "mention",
            mentionType: "brand-kit-asset",
            id: "asset-1",
            label: "Vogue Cover",
            assetType: "image",
            fileUrl: "https://example.com/brand.png",
          },
          {
            type: "image",
            assetId: "image-1",
            url: "https://example.com/upload.png",
            mimeType: "image/png",
            source: "upload",
            name: "upload.png",
          },
        ]}
      />,
    );

    expect(screen.getByText("Colorize")).toBeInTheDocument();
    const skillMention = screen.getByRole("button", { name: "Colorize" });
    await userEvent.tab();
    expect(skillMention).toHaveFocus();
    expect(screen.getByText("Vogue Cover")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /upload\.png/ }),
    ).toBeInTheDocument();
    const bubble = container.querySelector(".bg-muted");
    expect(bubble?.textContent).toContain(
      "before Colorize after Vogue Coverupload.png",
    );
    expect(bubble?.querySelector('[title="Vogue Cover"]')).toBeInTheDocument();
    expect(
      bubble?.querySelector('[aria-label="upload.png"]'),
    ).toBeInTheDocument();
  });

  it("shows an accessible image loading state until the image is ready", () => {
    const { rerender } = render(
      <ChatMessage
        role={assistantRole}
        contentBlocks={[
          {
            type: "tool",
            toolCallId: "image-loading",
            toolName: "generate_image",
            status: "running",
            input: { model: "google/nano-banana-pro", aspectRatio: "16:9" },
          },
        ]}
      />,
    );

    const status = screen.getByRole("status", { name: "图片生成中" });
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("图片生成中...");
    expect(screen.getAllByText("Nano Banana Pro")).toHaveLength(1);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();

    rerender(
      <ChatMessage
        role={assistantRole}
        contentBlocks={[
          {
            type: "tool",
            toolCallId: "image-loading",
            toolName: "generate_image",
            status: "completed",
            artifacts: [
              {
                type: "image",
                url: "https://example.com/generated.png",
                mimeType: "image/png",
                width: 1024,
                height: 576,
              },
            ],
          },
        ]}
      />,
    );

    expect(
      screen.queryByRole("status", { name: "图片生成中" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Generated image" }),
    ).toBeInTheDocument();
  });

  it("uses generated image dimensions and corrects them from the loaded image", () => {
    render(
      <ChatMessage
        role={assistantRole}
        contentBlocks={[
          {
            type: "tool",
            toolCallId: "tool-1",
            toolName: "generate_image",
            status: "completed",
            artifacts: [
              {
                type: "image",
                url: "https://example.com/generated.png",
                mimeType: "image/png",
                width: 1024,
                height: 576,
              },
            ],
          },
        ]}
      />,
    );

    const image = screen.getByRole("img", { name: "Generated image" });
    const preview = image.closest("button");
    expect(preview).toHaveStyle({ aspectRatio: "16 / 9" });
    expect(image).toHaveClass("object-contain");

    Object.defineProperty(image, "naturalWidth", {
      configurable: true,
      value: 600,
    });
    Object.defineProperty(image, "naturalHeight", {
      configurable: true,
      value: 800,
    });
    fireEvent.load(image);

    expect(preview).toHaveStyle({ aspectRatio: "3 / 4" });
  });
});

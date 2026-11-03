// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatMessage } from "../src/components/chat-message";
import { getAssetUrl } from "../src/lib/server-api";

vi.mock("../src/lib/server-api", () => ({ getAssetUrl: vi.fn() }));

const userRole = "user" as const;
const assistantRole = "assistant" as const;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ChatMessage inline content", () => {
  it("expands persisted compaction counts without exposing internal context blocks", () => {
    render(
      <ChatMessage
        role={assistantRole}
        contentBlocks={[
          {
            type: "system_notice",
            noticeType: "compaction",
            message: "较早的对话已整理为摘要",
            timestamp: "2026-11-03T12:00:00Z",
            details: {
              beforeTokens: 180000,
              afterTokens: 64000,
              compactedMessageCount: 20,
              retainedMessageCount: 6,
              historyVersion: 1,
            },
          },
          {
            type: "context_status",
            status: {
              route: "private-route",
              tokens: 64000,
              source: "estimate",
              capacitySource: "unknown",
              inputBudget: 120000,
              outputReserve: 8192,
              updatedAt: "2026-11-03T12:00:00Z",
            },
          },
        ]}
      />,
    );
    expect(screen.queryByText(/private-route/)).toBeNull();
    fireEvent.click(screen.getByText("较早的对话已整理为摘要"));
    expect(
      screen.getByText(/180,000 → 64,000/).closest("details"),
    ).toHaveAttribute("open");
  });
  it("renders a persisted compaction notice as a quiet status message", () => {
    render(
      <ChatMessage
        role={assistantRole}
        contentBlocks={[
          {
            type: "system_notice",
            noticeType: "compaction",
            message: "历史消息和图片仍可查看。",
            timestamp: "2026-11-02T12:00:00Z",
          },
        ]}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "历史消息和图片仍可查看。",
    );
  });
  it.each([
    ["data:image/png;base64,aGVsbG8=", "data:image/png;base64,aGVsbG8="],
    [
      "blob:http://localhost:3000/canvas-image",
      "blob:http://localhost:3000/canvas-image",
    ],
    [
      "https://old.test/storage/v1/object/sign/project-assets/canvas.png?token=expired",
      "http://localhost:3001/api/local-files/project-assets/canvas.png",
    ],
  ])(
    "previews a sent canvas reference using its image URL: %s",
    (url, expectedUrl) => {
      render(
        <ChatMessage
          role={userRole}
          accessToken="token"
          contentBlocks={[
            {
              type: "image",
              assetId: "canvas-element-1",
              url,
              mimeType: "image/png",
              source: "canvas-ref",
              name: "Image 3",
            },
          ]}
        />,
      );

      const pill = screen.getByRole("button", { name: "Image 3" });
      const thumbnail = pill.querySelector("img");
      if (!thumbnail) throw new Error("Expected a canvas image thumbnail");
      expect(thumbnail).toHaveAttribute("src", expectedUrl);
      fireEvent.mouseEnter(pill);
      expect(screen.getByRole("img", { name: "Image 3" })).toHaveAttribute(
        "src",
        expectedUrl,
      );
      fireEvent.mouseLeave(pill);
      fireEvent.click(pill);
      const viewer = screen.getByRole("dialog", { name: "Image viewer" });
      expect(viewer.querySelector("img")).toHaveAttribute("src", expectedUrl);

      fireEvent.error(thumbnail);
      expect(getAssetUrl).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Image unavailable")).toBeInTheDocument();
    },
  );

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
    expect(
      screen.getByRole("button", { name: "upload.png" }).querySelector("img"),
    ).toHaveAttribute("src", "http://localhost:3001/api/uploads/image-1/file");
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

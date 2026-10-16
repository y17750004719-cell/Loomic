// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChatMessage } from "../src/components/chat-message";

describe("ChatMessage inline content", () => {
  it("renders text, skill, asset, and image in content block order", () => {
    const { container } = render(
      <ChatMessage
        role="user"
        accessToken="token"
        contentBlocks={[
          { type: "text", text: "before " },
          { type: "mention", mentionType: "skill", id: "skill-1", label: "Colorize", slug: "colorize" },
          { type: "text", text: " after " },
          {
            type: "mention",
            mentionType: "brand-kit-asset",
            id: "asset-1",
            label: "Vogue Cover",
            assetType: "image",
            fileUrl: "https://example.com/brand.png",
          },
          { type: "image", assetId: "image-1", url: "https://example.com/upload.png", mimeType: "image/png", source: "upload", name: "upload.png" },
        ]}
      />,
    );

    expect(screen.getByText("Colorize")).toBeInTheDocument();
    expect(screen.getByText("Vogue Cover")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /upload\.png/ })).toBeInTheDocument();
    const bubble = container.querySelector(".bg-muted");
    expect(bubble?.textContent).toContain("before Colorize after Vogue Coverupload.png");
    expect(bubble?.querySelector('[title="Vogue Cover"]')).toBeInTheDocument();
    expect(bubble?.querySelector('[aria-label="upload.png"]')).toBeInTheDocument();
  });
});

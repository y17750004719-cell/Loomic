// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MessageMentionPicker } from "../src/components/canvas-image-picker";
afterEach(cleanup);
it("renders a workflow image candidate in the mention picker", () => {
  render(
    <MessageMentionPicker
      items={[
        {
          kind: "canvas-image",
          id: "node",
          assetId: "asset",
          name: "Company logo",
          url: "https://example.test/image.png",
          thumbnailUrl: "https://example.test/image.png",
          mimeType: "image/png",
        },
      ]}
      query="logo"
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByRole("img", { name: "Company logo" })).toHaveAttribute(
    "src",
    "https://example.test/image.png",
  );
});

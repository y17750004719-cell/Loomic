// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  HomePrompt,
  type HomePromptHandle,
} from "../src/components/home-prompt";
import type { HomeExampleSelection } from "../src/lib/home-example-seeds";

vi.mock("../src/components/agent-model-selector", () => ({
  AgentModelSelector: () => <span data-testid="agent-selector" />,
}));
vi.mock("../src/components/image-model-preference", () => ({
  ImageModelPreferencePopover: () => null,
}));
vi.mock("../src/hooks/use-agent-model", () => ({
  useAgentModel: () => ({ model: "agent-model" }),
}));
vi.mock("../src/hooks/use-image-model-preference", () => ({
  useImageModelPreference: () => ({
    preference: { mode: "manual", models: ["image-model"] },
  }),
}));
vi.mock("../src/hooks/use-video-model-preference", () => ({
  useVideoModelPreference: () => ({
    preference: { mode: "manual", models: ["video-model"] },
  }),
}));

const seed: HomeExampleSelection = {
  categoryKey: "design",
  categoryLabel: "Design",
  title: "Poster",
  prompt: "Make a poster",
  previewImages: [],
  inputMentions: [
    {
      type: "image",
      name: "Product",
      imgSrc: "https://example.test/product.png",
    },
    { type: "tool", name: "Tool", imgSrc: "https://example.test/tool.svg" },
  ],
};

describe("HomePrompt", () => {
  afterEach(() => {
    cleanup();
  });

  it("fills through its handle and submits the selected model preferences", async () => {
    const onSubmit = vi.fn();
    const ref = { current: null } as React.RefObject<HomePromptHandle | null>;
    render(<HomePrompt ref={ref} onSubmit={onSubmit} />);

    act(() => ref.current?.fill("filled prompt"));
    const input = screen.getByPlaceholderText("让 Loomic 帮你设计...");
    expect(input).toHaveValue("filled prompt");
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));

    expect(onSubmit).toHaveBeenCalledWith(
      "filled prompt",
      undefined,
      { mode: "manual", models: ["image-model"] },
      { mode: "manual", models: ["video-model"] },
      "agent-model",
    );
    expect(input).toHaveValue("");
  });

  it("merges seed image mentions with uploaded attachments and can clear the seed", async () => {
    const onSubmit = vi.fn();
    const onClear = vi.fn();
    const attachment = {
      assetId: "upload-1",
      url: "https://example.test/upload.png",
      mimeType: "image/png",
      source: "upload" as const,
      name: "upload.png",
    };
    render(
      <HomePrompt
        onSubmit={onSubmit}
        selectedSeed={seed}
        onClearSelectedSeed={onClear}
        readyAttachments={[attachment]}
        attachments={[]}
      />,
    );

    expect(screen.getByText("Poster")).toBeInTheDocument();
    expect(screen.getByAltText("Product")).toBeInTheDocument();
    await userEvent.type(
      screen.getByPlaceholderText("让 Loomic 帮你设计..."),
      "seed prompt",
    );
    await userEvent.click(screen.getByRole("button", { name: "Submit" }));

    expect(onSubmit).toHaveBeenCalledWith(
      "seed prompt",
      [
        attachment,
        {
          assetId: "seed-design-0",
          url: "https://example.test/product.png",
          mimeType: "image/webp",
          source: "upload",
          name: "Product",
        },
      ],
      { mode: "manual", models: ["image-model"] },
      { mode: "manual", models: ["video-model"] },
      "agent-model",
    );
    await userEvent.click(screen.getByRole("button", { name: "清除" }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it("submits on Enter but ignores IME composition and handles pasted images", async () => {
    const onSubmit = vi.fn();
    const onAddFiles = vi.fn();
    render(<HomePrompt onSubmit={onSubmit} onAddFiles={onAddFiles} />);
    const input = screen.getByPlaceholderText("让 Loomic 帮你设计...");
    await userEvent.type(input, "hello");
    fireEvent(
      input,
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        isComposing: true,
      }),
    );
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
    expect(onSubmit).toHaveBeenCalledOnce();

    const file = new File(["image"], "pasted.png", { type: "image/png" });
    fireEvent.paste(input, {
      clipboardData: {
        items: [{ type: "image/png", getAsFile: () => file }],
      },
    });
    expect(onAddFiles).toHaveBeenCalledWith([file]);
  });
});

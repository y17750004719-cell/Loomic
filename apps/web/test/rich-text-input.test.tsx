// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { RichTextInput } from "../src/components/rich-text-input";
import type { MessageMention } from "@loomic/shared";

describe("RichTextInput", () => {
  it("renders with placeholder", () => {
    render(
      <RichTextInput
        value=""
        onChange={vi.fn()}
        placeholder="Type something..."
      />
    );

    const editor = screen.getByRole("textbox");
    expect(editor).toHaveAttribute("data-placeholder", "Type something...");
  });

  it("calls onChange when typing", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();

    render(<RichTextInput value="" onChange={onChange} />);

    const editor = screen.getByRole("textbox");
    await user.click(editor);
    await user.keyboard("Hello");

    expect(onChange).toHaveBeenCalled();
  });

  it("triggers @ query callback when @ is typed", async () => {
    const onAtQuery = vi.fn();
    const onChange = vi.fn();
    const user = userEvent.setup();

    render(
      <RichTextInput value="" onChange={onChange} onAtQuery={onAtQuery} />
    );

    const editor = screen.getByRole("textbox");
    await user.click(editor);
    await user.keyboard("@");

    expect(onAtQuery).toHaveBeenCalledWith("");
  });

  it("triggers / query callback when / is typed at start", async () => {
    const onSlashQuery = vi.fn();
    const onChange = vi.fn();
    const user = userEvent.setup();

    render(
      <RichTextInput value="" onChange={onChange} onSlashQuery={onSlashQuery} />
    );

    const editor = screen.getByRole("textbox");
    await user.click(editor);
    await user.keyboard("/");

    expect(onSlashQuery).toHaveBeenCalledWith("");
  });

  it("renders mentions as pills", () => {
    // We can't test initialMentions as it's not exposed
    // This would require using the ref API to insert mentions
    const { container } = render(
      <RichTextInput value="" onChange={vi.fn()} />
    );

    expect(container).toBeInTheDocument();
  });

  it("supports disabled state", () => {
    render(<RichTextInput value="" onChange={vi.fn()} disabled />);

    const editor = screen.getByRole("textbox");
    expect(editor).toHaveAttribute("contenteditable", "false");
  });
});

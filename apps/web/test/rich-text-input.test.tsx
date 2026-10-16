// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ContentBlock } from "@loomic/shared";

import {
  RichTextInput,
  type RichTextInputHandle,
} from "../src/components/rich-text-input";

function placeCaret(input: HTMLElement, node: Node, offset: number) {
  input.focus();
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  fireEvent(document, new Event("selectionchange"));
}

function beforeNativeEdit(input: HTMLElement, inputType: string) {
  fireEvent(input, new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType }));
}

function deletionFixture(kind = "skill") {
  const ref = createRef<RichTextInputHandle>();
  const onChange = vi.fn();
  const onInlineBlocksChange = vi.fn();
  render(<><RichTextInput ref={ref} value="" onChange={onChange} onInlineBlocksChange={onInlineBlocksChange} /><button>outside</button></>);
  act(() => {
    if (kind === "skill") ref.current?.insertMention({ mentionType: "skill", id: "skill", label: "Design", slug: "design" });
    else if (kind === "brand") ref.current?.insertMention({ mentionType: "brand-kit-asset", id: "brand", label: "Logo", assetType: "logo", fileUrl: "https://example.com/logo.png" });
    else ref.current?.insertImage({ id: "image", assetId: "asset", url: "https://example.com/image.png", mimeType: "image/png", source: kind === "canvas" ? "canvas-ref" : "upload", name: "image.png" });
  });
  const input = screen.getByRole("textbox");
  const pill = input.querySelector<HTMLElement>("[data-inline-node]")!;
  input.lastChild!.textContent = " 后续文字";
  const prefix = document.createTextNode("前置abc");
  input.prepend(prefix);
  placeCaret(input, prefix, prefix.length);
  return { ref, input, pill, prefix, onChange, onInlineBlocksChange };
}

function Harness() {
  const ref = useRef<RichTextInputHandle>(null);
  const [blocks, setBlocks] = useState<ContentBlock[]>([]);
  return (
    <>
      <RichTextInput
        ref={ref}
        value=""
        onChange={() => {}}
        onInlineBlocksChange={setBlocks}
      />
      <button
        type="button"
        onClick={() =>
          ref.current?.replaceTriggerWithMention(
            { mentionType: "skill", id: "s1", label: "Polish", slug: "polish" },
            "/",
          )
        }
      >
        insert
      </button>
      <button
        type="button"
        onClick={() =>
          ref.current?.replaceTriggerWithImage(
            {
              id: "i2",
              assetId: "a2",
              url: "https://example.com/brand.png",
              mimeType: "image/png",
              source: "canvas-ref",
              name: "A very long canvas image name.png",
            },
            "@",
          )
        }
      >
        replace-image
      </button>
      <button
        type="button"
        onClick={() =>
          ref.current?.replaceTriggerWithMention(
            {
              mentionType: "brand-kit-asset",
              id: "brand",
              label: "Logo",
              assetType: "logo",
              fileUrl: "https://example.com/logo.png",
            },
            "@",
          )
        }
      >
        replace-brand
      </button>
      <button
        type="button"
        onClick={() =>
          ref.current?.insertImage({
            id: "i1",
            assetId: "a1",
            url: "https://example.com/a.png",
            mimeType: "image/png",
            source: "upload",
            name: "a.png",
          })
        }
      >
        image
      </button>
      <output data-testid="blocks">
        {blocks
          .map((block) =>
            block.type === "text"
              ? `text:${block.text}`
              : block.type === "mention"
                ? `mention:${block.label}`
                : block.type === "image"
                  ? `image:${block.name}`
                  : block.type,
          )
          .join("|")}
      </output>
    </>
  );
}

describe("RichTextInput", () => {
  afterEach(cleanup);
  describe.each(["skill", "brand", "canvas", "upload"])("deleting before %s", (kind) => {
    it.each(["deleteContentBackward", "deleteContentForward", "deleteContent", "deleteByCut", "historyUndo", "historyRedo"])(
      "removes only the new browser placeholder after %s and keeps the caret before the pill",
      async (inputType) => {
        const { ref, input, pill, prefix, onChange, onInlineBlocksChange } = deletionFixture(kind);
        const user = userEvent.setup();
        if (inputType === "deleteContentForward") placeCaret(input, prefix, 0);
        if (inputType === "deleteContent" || inputType === "deleteByCut") {
          const range = document.createRange();
          range.selectNode(prefix);
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(range);
        }
        beforeNativeEdit(input, inputType);
        prefix.replaceWith(document.createElement("br"));
        placeCaret(input, input, 0);
        fireEvent.input(input, { inputType });

        expect(input.querySelector("br")).toBeNull();
        expect(input.firstChild).toBe(pill);
        expect(input).toHaveFocus();
        expect(window.getSelection()!.anchorNode).toBe(input);
        expect(window.getSelection()!.anchorOffset).toBe(0);
        expect(ref.current?.getValue()).toBe(" 后续文字");
        const blocks = ref.current!.getInlineBlocks();
        expect(blocks.map((block) => block.type)).toEqual([kind === "skill" || kind === "brand" ? "mention" : "image", "text"]);
        expect(onInlineBlocksChange).toHaveBeenLastCalledWith(blocks);
        expect(onChange).toHaveBeenLastCalledWith(" 后续文字");
        await user.keyboard("继续");
        expect(input.firstChild?.textContent).toBe("继续");
        expect(input.querySelector("[data-inline-node]")).toBe(pill);
        expect(ref.current?.getValue()).toBe("继续 后续文字");
      },
    );
  });

  it.each(["BR", "BR BR", "DIV", "P"])("preserves existing %s line boundaries when clearing a new placeholder", (tag) => {
    const { ref, input, pill, prefix } = deletionFixture();
    let line = input;
    if (tag.startsWith("BR")) {
      input.prepend(document.createTextNode("第一行"), ...tag.split(" ").map(() => document.createElement("br")));
    }
    else {
      const first = document.createElement(tag);
      first.textContent = "第一行";
      line = document.createElement(tag);
      line.append(...Array.from(input.childNodes));
      input.append(first, line);
    }
    const existing = Array.from(input.querySelectorAll("br,div,p"));
    placeCaret(input, prefix, prefix.length);
    beforeNativeEdit(input, "deleteContentBackward");
    prefix.replaceWith(document.createElement("br"));
    placeCaret(input, line, 0);
    fireEvent.input(input, { inputType: "deleteContentBackward" });
    expect(Array.from(input.querySelectorAll("br,div,p"))).toEqual(existing);
    const expected = `第一行${tag === "BR BR" ? "\n\n" : "\n"} 后续文字`;
    expect(ref.current?.getValue()).toBe(expected);
    expect(ref.current?.getInlineBlocks().filter((block) => block.type === "text").map((block) => block.text).join("")).toBe(expected);
    expect(pill.parentNode).toBe(line);
  });

  it("unwraps a newly created empty block without replacing adjacent pills", () => {
    const { ref, input, pill, prefix } = deletionFixture();
    act(() => ref.current?.insertImage({ id: "second", assetId: "second", url: "https://example.com/second.png", mimeType: "image/png", source: "upload" }));
    const pills = Array.from(input.querySelectorAll("[data-inline-node]"));
    placeCaret(input, prefix, prefix.length);
    beforeNativeEdit(input, "deleteContentBackward");
    const block = document.createElement("div");
    block.append(document.createElement("br"));
    prefix.replaceWith(block);
    placeCaret(input, block, 0);
    fireEvent.input(input, { inputType: "deleteContentBackward" });
    expect(input.querySelector("br,div,p")).toBeNull();
    expect(Array.from(input.querySelectorAll("[data-inline-node]"))).toEqual(pills);
    expect(pill).toBeInTheDocument();
    expect(ref.current?.getValue()).not.toContain("\n");
  });

  it.each(["deleteContentBackward", "insertLineBreak", "insertParagraph"])("keeps deliberate line breaks during %s", (inputType) => {
    const { ref, input, pill, prefix } = deletionFixture();
    const deliberateBreak = document.createElement("br");
    pill.before(deliberateBreak);
    placeCaret(input, prefix, prefix.length);
    beforeNativeEdit(input, inputType);
    prefix.remove();
    placeCaret(input, input, 0);
    fireEvent.input(input, { inputType });
    expect(deliberateBreak).toBeInTheDocument();
    expect(ref.current?.getValue()).toBe("\n 后续文字");
  });

  it("defers placeholder cleanup until composition ends", () => {
    const { ref, input, prefix } = deletionFixture();
    fireEvent.compositionStart(input);
    beforeNativeEdit(input, "deleteCompositionText");
    prefix.replaceWith(document.createElement("br"));
    placeCaret(input, input, 0);
    fireEvent.input(input, { inputType: "deleteCompositionText", isComposing: true });
    expect(input.querySelector("br")).not.toBeNull();
    fireEvent.compositionEnd(input);
    expect(input.querySelector("br")).toBeNull();
    expect(ref.current?.getValue()).toBe(" 后续文字");
  });

  it.each(["historyUndo", "historyRedo"])("repairs grouped %s when Chromium omits beforeinput", (inputType) => {
    const { ref, input, pill, prefix } = deletionFixture();
    fireEvent.input(input, { inputType: "insertText" });
    prefix.replaceWith(document.createElement("br"));
    placeCaret(input, input, 0);
    fireEvent.input(input, { inputType });
    expect(input.firstChild).toBe(pill);
    expect(input.querySelector("br")).toBeNull();
    expect(ref.current?.getValue()).toBe(" 后续文字");
  });

  it("does not reuse a deletion snapshot for a later deliberate newline or steal focus", () => {
    const { ref, input, prefix } = deletionFixture();
    beforeNativeEdit(input, "deleteContentBackward");
    prefix.data = "前置ab";
    fireEvent.input(input, { inputType: "deleteContentBackward" });
    beforeNativeEdit(input, "insertLineBreak");
    prefix.replaceWith(document.createElement("br"));
    screen.getByRole("button", { name: "outside" }).focus();
    fireEvent.input(input, { inputType: "insertLineBreak" });
    expect(input.querySelector("br")).not.toBeNull();
    expect(ref.current?.getValue()).toBe("\n 后续文字");
    expect(screen.getByRole("button", { name: "outside" })).toHaveFocus();
  });

  it("does not restore editor focus when cleaning a placeholder after focus has moved", () => {
    const { input, prefix } = deletionFixture();
    beforeNativeEdit(input, "deleteContentBackward");
    prefix.replaceWith(document.createElement("br"));
    screen.getByRole("button", { name: "outside" }).focus();
    const selection = window.getSelection()!.getRangeAt(0).cloneRange();
    fireEvent.input(input, { inputType: "deleteContentBackward" });
    expect(input.querySelector("br")).toBeNull();
    expect(screen.getByRole("button", { name: "outside" })).toHaveFocus();
    expect(window.getSelection()!.getRangeAt(0).compareBoundaryPoints(Range.START_TO_START, selection)).toBe(0);
  });

  it("replaces a slash trigger with an inline skill and preserves mixed order", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole("textbox");
    await user.type(input, "/pol");
    await user.click(screen.getByRole("button", { name: "insert" }));
    await user.click(screen.getByRole("button", { name: "image" }));

    expect(input).not.toHaveTextContent("/pol");
    expect(input).toHaveTextContent("Polish");
    expect(input.querySelectorAll('[data-inline-node="mention"]')).toHaveLength(
      1,
    );
    expect(input.querySelectorAll('[data-inline-node="image"]')).toHaveLength(
      1,
    );
    expect(screen.getByTestId("blocks")).toHaveTextContent(
      "mention:Polish|text: |image:a.png|text:",
    );
  });

  it("deletes an inline image as one atomic item", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole("textbox");
    await user.click(screen.getByRole("button", { name: "image" }));
    const range = document.createRange();
    range.selectNodeContents(input);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(
      input.querySelector('[data-inline-node="image"]'),
    ).not.toBeInTheDocument();
  });

  it.each(["direct", "attachment"] as const)(
    "dismisses the preview when removing a %s image without a mouseout event",
    (source) => {
      const ref = createRef<RichTextInputHandle>();
      const onRemoveAttachment = vi.fn();
      const image = {
        id: "preview-image",
        assetId: "asset-1",
        url: "https://example.com/preview.png",
        preview: "https://example.com/preview.png",
        mimeType: "image/png",
        source: "upload" as const,
        uploading: false,
        name: "preview.png",
      };
      render(
        <RichTextInput
          ref={ref}
          value=""
          onChange={() => {}}
          attachments={source === "attachment" ? [image] : []}
          onRemoveAttachment={onRemoveAttachment}
        />,
      );
      if (source === "direct") act(() => ref.current?.insertImage(image));
      const input = screen.getByRole("textbox");
      const pill = input.querySelector<HTMLElement>('[data-inline-node="image"]')!;
      fireEvent.mouseOver(pill);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Remove preview.png" }));

      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
      expect(input.querySelector('[data-inline-node="image"]')).toBeNull();
      expect(ref.current?.getInlineBlocks().some((block) => block.type === "image")).toBe(false);
      expect(onRemoveAttachment).toHaveBeenCalledWith("preview-image");
    },
  );

  it("does not open a preview over the remove or retry control", () => {
    render(
      <RichTextInput
        value=""
        onChange={() => {}}
        attachments={[{
          id: "failed-image",
          preview: "https://example.com/preview.png",
          mimeType: "image/png",
          source: "upload",
          uploading: false,
          error: "Upload failed",
          name: "preview.png",
        }]}
      />,
    );
    const input = screen.getByRole("textbox");
    const pill = input.querySelector<HTMLElement>('[data-inline-node="image"]')!;
    for (const action of ["remove", "retry"]) {
      fireEvent.mouseOver(pill);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      const control = pill.querySelector<HTMLElement>(`[data-inline-action="${action}"]`)!;
      fireEvent.mouseOver(control, { relatedTarget: pill });
      fireEvent.focus(control);
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    }
  });

  it.each(["clear", "removeImage", "Backspace", "Escape", "input", "blur", "mouseleave", "window blur", "scroll"])(
    "dismisses an existing preview on %s",
    (action) => {
      const ref = createRef<RichTextInputHandle>();
      render(<RichTextInput ref={ref} value="" onChange={() => {}} />);
      act(() => ref.current?.insertImage({
        id: "preview-image",
        url: "https://example.com/preview.png",
        mimeType: "image/png",
        source: "upload",
        name: "preview.png",
      }));
      const input = screen.getByRole("textbox");
      const pill = input.querySelector<HTMLElement>('[data-inline-node="image"]')!;
      fireEvent.mouseOver(pill);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();

      if (action === "clear") act(() => ref.current?.clear());
      else if (action === "removeImage") act(() => ref.current?.removeImage("preview-image"));
      else if (action === "Backspace" || action === "Escape") fireEvent.keyDown(pill, { key: action });
      else if (action === "input") fireEvent.input(input);
      else if (action === "blur") fireEvent.blur(pill);
      else if (action === "mouseleave") fireEvent.mouseLeave(input);
      else if (action === "window blur") fireEvent(window, new Event("blur"));
      else fireEvent.scroll(input);

      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    },
  );

  it("replaces an @ trigger with an inline canvas image", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole("textbox");
    await user.type(input, "@canvas");
    await user.click(screen.getByRole("button", { name: "replace-image" }));

    expect(input).not.toHaveTextContent("@canvas");
    expect(
      input.querySelector('[data-inline-node="image"] img'),
    ).toHaveAttribute("src", "https://example.com/brand.png");
    expect(screen.getByTestId("blocks")).toHaveTextContent(
      "image:A very long canvas image name.png",
    );
  });

  it("reports only the trigger at the current caret, including an empty query", () => {
    const onAtQuery = vi.fn();
    render(
      <RichTextInput value="" onChange={() => {}} onAtQuery={onAtQuery} />,
    );
    const input = screen.getByRole("textbox");
    input.focus();
    input.textContent = "hello @logo tail @";
    const text = input.firstChild!;
    const caretAt = (offset: number) => {
      const range = document.createRange();
      range.setStart(text, offset);
      range.collapse(true);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      fireEvent(document, new Event("selectionchange"));
    };
    caretAt(18);
    expect(onAtQuery).toHaveBeenLastCalledWith("");
    caretAt(11);
    expect(onAtQuery).toHaveBeenLastCalledWith("logo");
    caretAt(5);
    expect(onAtQuery).toHaveBeenLastCalledWith(null);
    caretAt(16);
    expect(onAtQuery).toHaveBeenLastCalledWith(null);
  });

  it("replaces only the current brand query across text nodes after focus leaves the editor", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole("textbox");
    input.append(
      document.createTextNode("before @lo"),
      document.createTextNode("go after @old"),
    );
    const range = document.createRange();
    range.setStart(input.lastChild!, 2);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    fireEvent.input(input);
    window.getSelection()?.removeAllRanges();
    await user.click(screen.getByRole("button", { name: "replace-brand" }));
    expect(input).toHaveTextContent("before Logo after @old");
    expect(input).not.toHaveTextContent("@logo");
    expect(
      input.querySelector('[data-inline-node="mention"] img'),
    ).toHaveAttribute("src", "https://example.com/logo.png");
  });

  it("detects and replaces a trigger when the caret is an element boundary", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole("textbox");
    input.append(
      document.createTextNode("@canvas"),
      document.createTextNode(" tail"),
    );
    const range = document.createRange();
    range.setStart(input, 1);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    fireEvent.input(input);
    await user.click(screen.getByRole("button", { name: "replace-image" }));
    expect(input).not.toHaveTextContent("@canvas");
    expect(input).toHaveTextContent("tail");
    expect(input.querySelectorAll('[data-inline-node="image"]')).toHaveLength(
      1,
    );
  });

  describe.each(["@", "/"] as const)("%s at the start", (trigger) => {
    it.each(["empty", "Chinese text", "English text", "skill", "image", "DIV", "P", "BR"])(
      "reports an empty query before existing %s content",
      (context) => {
        const ref = createRef<RichTextInputHandle>();
        const onQuery = vi.fn();
        render(<RichTextInput ref={ref} value="" onChange={() => {}} onAtQuery={trigger === "@" ? onQuery : undefined} onSlashQuery={trigger === "/" ? onQuery : undefined} />);
        const input = screen.getByRole("textbox");
        if (context === "skill") act(() => ref.current?.insertMention({ mentionType: "skill", id: "existing", label: "Existing", slug: "existing" }));
        else if (context === "image") act(() => ref.current?.insertImage({ id: "existing", assetId: "existing", url: "https://example.com/existing.png", mimeType: "image/png", source: "upload" }));
        else if (context === "Chinese text") input.textContent = "帮我设计海报";
        else if (context === "English text") input.textContent = "Design a poster";
        const prefix = document.createTextNode(trigger);
        if (context === "DIV" || context === "P") {
          const previousLine = document.createElement(context.toLowerCase());
          previousLine.textContent = "第一行";
          const line = document.createElement(context.toLowerCase());
          line.append(prefix, document.createTextNode("帮我设计海报"));
          input.append(previousLine, line);
        } else if (context === "BR") input.append(document.createTextNode("第一行"), document.createElement("br"), prefix, document.createTextNode("帮我设计海报"));
        else input.prepend(prefix);
        placeCaret(input, prefix, 1);
        fireEvent.input(input);
        expect(onQuery).toHaveBeenLastCalledWith("");
        act(() => ref.current?.replaceTriggerWithMention({ mentionType: "skill", id: "new", label: "New", slug: "new" }, trigger));
        expect(input).not.toHaveTextContent(trigger);
        if (["Chinese text", "DIV", "P", "BR"].includes(context)) expect(input).toHaveTextContent("帮我设计海报");
        if (context === "skill" || context === "image") expect(input.querySelectorAll("[data-inline-node]")).toHaveLength(2);
        if (["DIV", "P", "BR"].includes(context)) {
          expect(ref.current?.getValue()).toBe("第一行\n 帮我设计海报");
          const blocks = ref.current?.getInlineBlocks() ?? [];
          expect(blocks.filter((b) => b.type === "text").map((b) => b.text).join("")).toBe("第一行\n 帮我设计海报");
        }
      },
    );
  });

  it.each([
    ["insert", "/pol", "Polish"],
    ["replace-brand", "@lo", "Logo"],
    ["replace-image", "@canvas", "A very long canvas image name.png"],
    ["image", "", "a.png"],
  ])("returns focus after %s and continues typing before existing text", async (button, query, label) => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole("textbox");
    input.textContent = "帮我设计海报";
    placeCaret(input, input.firstChild!, 0);
    if (query) await user.keyboard(query);
    await user.click(screen.getByRole("button", { name: button }));
    expect(input).toHaveFocus();
    const range = window.getSelection()!.getRangeAt(0);
    expect(range.collapsed).toBe(true);
    expect(range.startContainer.nodeType).toBe(Node.TEXT_NODE);
    expect(range.startContainer.textContent).toBe(" ");
    expect(range.startOffset).toBe(1);
    expect((range.startContainer.previousSibling as HTMLElement).dataset.inlineNode).toBeTruthy();
    await user.keyboard("继续");
    expect(input.textContent?.replace("×", "")).toBe(`${label} 继续帮我设计海报`);
  });

  it("keeps a newly chosen caret on focus instead of restoring the old one", () => {
    render(<RichTextInput value="" onChange={() => {}} />);
    const input = screen.getByRole("textbox");
    input.textContent = "existing text";
    placeCaret(input, input.firstChild!, 13);
    input.blur();
    const range = document.createRange();
    range.setStart(input.firstChild!, 0);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    input.focus();
    expect(window.getSelection()!.getRangeAt(0).startOffset).toBe(0);
  });

  it.each(["ready", "failed", "retry"])("updates an upload to %s without inserting again or stealing focus", (state) => {
    const image = { id: "upload", preview: "blob:preview", mimeType: "image/png", source: "upload" as const, uploading: true, name: "upload.png" };
    const onChange = vi.fn();
    const { rerender } = render(<><RichTextInput value="" onChange={onChange} attachments={[image]} /><button>outside</button></>);
    const input = screen.getByRole("textbox");
    const text = document.createTextNode("original text");
    input.append(text);
    placeCaret(input, text, 3);
    screen.getByRole("button", { name: "outside" }).focus();
    const before = window.getSelection()!.getRangeAt(0).cloneRange();
    const updated = state === "ready" ? { ...image, uploading: false, assetId: "uploaded", url: "https://example.com/ready.png" } : state === "failed" ? { ...image, uploading: false, error: "Failed" } : { ...image };
    rerender(<><RichTextInput value="" onChange={onChange} attachments={[updated]} /><button>outside</button></>);
    expect(screen.getByRole("button", { name: "outside" })).toHaveFocus();
    expect(input.querySelectorAll('[data-inline-node="image"]')).toHaveLength(1);
    expect(window.getSelection()!.getRangeAt(0).startContainer).toBe(before.startContainer);
    expect(window.getSelection()!.getRangeAt(0).startOffset).toBe(before.startOffset);
  });

  it("suppresses triggers and submission during IME, then detects the committed query", () => {
    const onAtQuery = vi.fn();
    const onKeyDown = vi.fn();
    render(<RichTextInput value="" onChange={() => {}} onAtQuery={onAtQuery} onKeyDown={onKeyDown} />);
    const input = screen.getByRole("textbox");
    input.textContent = "@";
    placeCaret(input, input.firstChild!, 1);
    fireEvent.compositionStart(input);
    expect(onAtQuery).toHaveBeenLastCalledWith(null);
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.input(input);
    expect(onKeyDown).not.toHaveBeenCalled();
    expect(onAtQuery).toHaveBeenLastCalledWith(null);
    fireEvent.compositionEnd(input);
    expect(onAtQuery).toHaveBeenLastCalledWith("");
  });

  it.each([false, true])("preserves an existing empty-line break but clears a newly created deletion placeholder (existing: %s)", (existing) => {
    const onRemoveAttachment = vi.fn();
    render(<RichTextInput value="" onChange={() => {}} onRemoveAttachment={onRemoveAttachment} attachments={[{ id: "image", assetId: "asset", preview: "https://example.test/image.png", url: "https://example.test/image.png", uploading: false, source: "canvas-ref", mimeType: "image/png" }]} />);
    const input = screen.getByRole("textbox");
    const lineBreak = document.createElement("br");
    if (existing) input.append(lineBreak);
    const range = document.createRange();
    range.selectNodeContents(input);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    beforeNativeEdit(input, "deleteContentBackward");
    input.replaceChildren(lineBreak);
    fireEvent.input(input, { inputType: "deleteContentBackward" });
    expect(input.querySelector("br")).toBe(existing ? lineBreak : null);
    expect(onRemoveAttachment).toHaveBeenCalledWith("image");
  });

  it("keeps the picker closed on Escape keyup", () => {
    const onSlashQuery = vi.fn();
    render(<RichTextInput value="" onChange={() => {}} onSlashQuery={onSlashQuery} />);
    const input = screen.getByRole("textbox");
    input.textContent = "/";
    placeCaret(input, input.firstChild!, 1);
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.keyUp(input, { key: "Escape" });
    expect(onSlashQuery).toHaveBeenLastCalledWith(null);
  });
});

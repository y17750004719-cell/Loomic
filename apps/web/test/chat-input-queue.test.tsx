import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatInput } from "../src/components/chat-input";
import { ToastProvider } from "../src/components/toast";
import { useMessageQueue } from "../src/hooks/use-message-queue";

vi.mock("../src/components/agent-model-selector", () => ({
  AgentModelSelector: () => null,
}));
vi.mock("../src/components/image-model-preference", () => ({
  ImageModelPreferencePopover: () => null,
}));
vi.mock("../src/hooks/use-breakpoint", () => ({
  useBreakpoint: () => "desktop",
}));

afterEach(cleanup);

function setup(streaming = true, isUploading = false) {
  const onSend = vi.fn();
  function Harness() {
    const messageQueue = useMessageQueue();
    return (
      <ToastProvider>
        <ChatInput
          streaming={streaming}
          messageQueue={messageQueue}
          onSend={onSend}
          isUploading={isUploading}
        />
        <output>{messageQueue.length}</output>
      </ToastProvider>
    );
  }
  render(<Harness />);
  const input = screen.getByRole("textbox");
  input.textContent = "next question";
  fireEvent.input(input);
  return { input, onSend };
}

describe("ChatInput queue shortcuts", () => {
  it("keeps the context ring beside Send without submitting or changing the draft", async () => {
    const user = userEvent.setup();
    const { input, onSend } = setup(false);
    const ring = screen.getByRole("button", { name: "上下文用量：暂无统计" });
    expect(ring.nextElementSibling).toBe(
      screen.getByRole("button", { name: "Send message" }),
    );
    await user.click(ring);
    expect(screen.getByRole("dialog", { name: "上下文用量" })).toBeVisible();
    expect(input).toHaveTextContent("next question");
    expect(onSend).not.toHaveBeenCalled();
  });
  it.each(["Enter", "Tab"])("queues on %s while streaming", (key) => {
    const { input, onSend } = setup();
    fireEvent.keyDown(input, { key });
    expect(screen.getByText(/to queue/)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1");
    expect(input).toBeEmptyDOMElement();
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key });
    expect(screen.getByRole("status")).toHaveTextContent("1");
  });
  it.each(["Enter", "Tab"])("sends immediately on %s when idle", (key) => {
    const { input, onSend } = setup(false);
    expect(screen.getByText(/to send/)).toBeInTheDocument();
    fireEvent.keyDown(input, { key });
    expect(onSend).toHaveBeenCalledWith("next question");
  });
  it("preserves composition, Shift+Enter and Shift+Tab", () => {
    const { input } = setup();
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
    expect(input).toHaveTextContent("next question");
    expect(screen.getByRole("status")).toHaveTextContent("0");
  });
  it("keeps the draft while attachments upload", () => {
    const { input } = setup(true, true);
    fireEvent.keyDown(input, { key: "Tab" });
    expect(input).toHaveTextContent("next question");
    expect(screen.getByRole("status")).toHaveTextContent("0");
  });
  it("keeps a draft when the queue is full and ignores whitespace-only input", () => {
    const { input } = setup();
    input.textContent = "   ";
    fireEvent.input(input);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByRole("status")).toHaveTextContent("0");
    for (let i = 0; i < 11; i++) {
      input.textContent = `question ${i}`;
      fireEvent.input(input);
      fireEvent.keyDown(input, { key: "Enter" });
    }
    expect(screen.getByRole("status")).toHaveTextContent("10");
    expect(input).toHaveTextContent("question 10");
    expect(screen.getByText("Queue is full (10 messages)")).toBeInTheDocument();
  });
});

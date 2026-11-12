// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChatSidebarLayout } from "../src/components/chat-sidebar-layout";

describe("ChatSidebarLayout", () => {
  afterEach(() => {
    cleanup();
  });

  const baseProps = {
    open: true,
    panelContent: <div>Chat content</div>,
    sidebarWidth: 420,
    sidebarMin: 300,
    sidebarMax: 600,
    onToggle: vi.fn(),
    onMouseDown: vi.fn(),
    onTouchStart: vi.fn(),
    onResizeKeyDown: vi.fn(),
  };

  it("renders the mobile overlay and closes from the backdrop", () => {
    const onToggle = vi.fn();
    render(
      <ChatSidebarLayout
        {...baseProps}
        breakpoint="mobile"
        onToggle={onToggle}
      />,
    );

    expect(screen.getByText("Chat content")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close chat panel" }));
    expect(onToggle).toHaveBeenCalledOnce();
    expect(screen.queryByRole("separator")).not.toBeInTheDocument();
  });

  it.each(["mobile", "tablet"] as const)(
    "removes the %s backdrop when chat is collapsed",
    (breakpoint) => {
      render(
        <ChatSidebarLayout
          {...baseProps}
          breakpoint={breakpoint}
          open={false}
        />,
      );
      expect(screen.queryByText("Chat content")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Close chat panel" }),
      ).not.toBeInTheDocument();
    },
  );

  it("exposes the desktop resize controls and width bounds", () => {
    render(<ChatSidebarLayout {...baseProps} breakpoint="desktop" />);
    const resizeHandle = screen.getByRole("separator", {
      name: "Resize chat panel",
    });

    expect(resizeHandle).toHaveAttribute("aria-valuenow", "420");
    expect(resizeHandle).toHaveAttribute("aria-valuemin", "300");
    expect(resizeHandle).toHaveAttribute("aria-valuemax", "600");
    fireEvent.mouseDown(resizeHandle);
    fireEvent.touchStart(resizeHandle, { touches: [{ clientX: 10 }] });
    fireEvent.keyDown(resizeHandle, { key: "ArrowLeft" });
    expect(baseProps.onMouseDown).toHaveBeenCalledOnce();
    expect(baseProps.onTouchStart).toHaveBeenCalledOnce();
    expect(baseProps.onResizeKeyDown).toHaveBeenCalledOnce();
  });

  it("keeps desktop content hidden while collapsed", () => {
    render(
      <ChatSidebarLayout {...baseProps} breakpoint="desktop" open={false} />,
    );
    expect(screen.queryByText("Chat content")).not.toBeInTheDocument();
  });
});

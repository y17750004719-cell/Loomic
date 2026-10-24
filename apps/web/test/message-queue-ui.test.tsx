import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MessageQueueIndicator } from "../src/components/message-queue-indicator";

afterEach(cleanup);

it("hides an empty queue and opens a populated queue with the correct count", () => {
  const onViewQueue = vi.fn();
  const { rerender } = render(
    <MessageQueueIndicator queueLength={0} onViewQueue={onViewQueue} />,
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  for (const count of [1, 3]) {
    rerender(
      <MessageQueueIndicator queueLength={count} onViewQueue={onViewQueue} />,
    );
    expect(
      screen.getByText(`${count} message${count === 1 ? "" : "s"} queued`),
    ).toBeVisible();
  }
  fireEvent.click(screen.getByRole("button", { name: "View Queue" }));
  expect(onViewQueue).toHaveBeenCalledOnce();
});

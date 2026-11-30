// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { useConfirmDialog } from "../src/components/ui/confirm-dialog";

afterEach(cleanup);

function Harness({ onResult }: { onResult: (result: boolean) => void }) {
  const { confirm, dialog } = useConfirmDialog();
  return (
    <>
      {dialog}
      <button
        type="button"
        onClick={() =>
          void confirm({
            title: "VeryLongApplicationNameThatShouldWrap",
            description: "确定继续吗？",
            destructive: true,
          }).then(onResult)
        }
      >
        Open confirm
      </button>
    </>
  );
}

it("resolves confirmation and cancellation and renders destructive actions", async () => {
  const user = userEvent.setup();
  const onResult = vi.fn();
  render(<Harness onResult={onResult} />);
  await user.click(screen.getByRole("button", { name: "Open confirm" }));

  const dialog = screen.getByRole("dialog");
  expect(
    within(dialog).getByText("VeryLongApplicationNameThatShouldWrap"),
  ).toHaveClass("break-words");
  expect(within(dialog).getByRole("button", { name: "确认" })).toHaveClass(
    "bg-destructive/10",
  );
  await user.click(within(dialog).getByRole("button", { name: "确认" }));
  expect(onResult).toHaveBeenLastCalledWith(true);

  await user.click(screen.getByRole("button", { name: "Open confirm" }));
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "取消" }),
  );
  expect(onResult).toHaveBeenLastCalledWith(false);

  await user.click(screen.getByRole("button", { name: "Open confirm" }));
  await user.keyboard("{Escape}");
  expect(onResult).toHaveBeenLastCalledWith(false);
});

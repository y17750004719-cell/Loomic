import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "../src/components/toast";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ToastProvider", () => {
  it("keeps at most three concurrent notices", () => {
    const { result } = renderHook(() => useToast(), { wrapper: ToastProvider });
    act(() => {
      for (let n = 1; n <= 5; n++)
        result.current.toast(`failure ${n}`, "error");
    });
    expect(screen.getAllByRole("alert")).toHaveLength(3);
    expect(screen.queryByText("failure 1")).not.toBeInTheDocument();
    expect(screen.getByText("failure 5")).toBeInTheDocument();
  });

  it("updates a grouped notice and gives it a fresh five-second timeout", async () => {
    const scheduled = vi.spyOn(globalThis, "setTimeout");
    const cleared = vi.spyOn(globalThis, "clearTimeout");
    const { result } = renderHook(() => useToast(), { wrapper: ToastProvider });
    act(() =>
      result.current.toast("4 个任务失败", "error", {
        id: "jobs",
        duration: 5000,
      }),
    );
    const firstIndex = scheduled.mock.calls.findIndex(
      ([, duration]) => duration === 5000,
    );
    const firstTimer = scheduled.mock.results[firstIndex]?.value;
    act(() =>
      result.current.toast("5 个任务失败", "error", {
        id: "jobs",
        duration: 5000,
      }),
    );
    expect(cleared).toHaveBeenCalledWith(firstTimer);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent("5 个任务失败");
    const expiry = scheduled.mock.calls
      .filter(([, duration]) => duration === 5000)
      .at(-1)?.[0];
    expect(expiry).toBeTypeOf("function");
    act(() => (expiry as () => void)());
    await waitFor(() =>
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
    );
  });
});

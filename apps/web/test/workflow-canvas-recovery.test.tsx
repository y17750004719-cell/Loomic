import "@testing-library/jest-dom/vitest";
import assert from "node:assert/strict";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { canvas, getApi, show } from "./workflow-canvas.fixtures";
const api = getApi();

function unresolvedCanvas() {
  const detail = canvas();
  const node = detail.content.nodes[0];
  assert(node);
  node.data.status = "queued";
  return detail;
}

describe("workflow task recovery", () => {
  it("requests recovery only for unfinished nodes without IDs and polls the recovered job", async () => {
    const detail = unresolvedCanvas();
    const recovered = structuredClone(detail);
    assert(recovered.content.nodes[0]);
    recovered.content.nodes[0].data.jobId = "recovered";
    api.fetchWorkflowCanvas.mockResolvedValue({ canvas: recovered });
    api.fetchJob.mockResolvedValue({
      job: { id: "recovered", status: "running" },
    });
    show(detail);
    await waitFor(() =>
      expect(api.fetchJob).toHaveBeenCalledWith("token", "recovered"),
    );
    expect(api.fetchWorkflowCanvas).toHaveBeenCalledTimes(1);
    expect(api.fetchWorkflowCanvas).toHaveBeenCalledWith(
      "token",
      detail.id,
      true,
    );
    fireEvent.click(screen.getByRole("button", { name: "保存画布" }));
    await waitFor(() => expect(screen.getByText("已保存")).toBeInTheDocument());
    expect(
      api.saveWorkflowCanvas.mock.calls.at(-1)?.[2].nodes[0].data.jobId,
    ).toBe("recovered");
  });

  it("unlocks a pre-submission save when no task was ever queued", async () => {
    const detail = unresolvedCanvas();
    api.fetchWorkflowCanvas.mockResolvedValue({ canvas: detail });
    show(detail);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "生成图片" })).toBeEnabled(),
    );
    expect(api.fetchJob).not.toHaveBeenCalled();
  });

  it("retries a temporary recovery failure and cancels the retry on unmount", async () => {
    vi.useFakeTimers();
    api.fetchWorkflowCanvas.mockRejectedValue(new Error("Network unavailable"));
    const view = show(unresolvedCanvas());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole("alert")).toHaveTextContent("Network unavailable");
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(api.fetchWorkflowCanvas).toHaveBeenCalledTimes(2);
    view.unmount();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(api.fetchWorkflowCanvas).toHaveBeenCalledTimes(2);
  });

  it("retains job IDs on polling errors and recovers on the next interval", async () => {
    vi.useFakeTimers();
    const detail = unresolvedCanvas();
    assert(detail.content.nodes[0]);
    detail.content.nodes[0].data.jobId = "pending";
    api.fetchJob
      .mockRejectedValueOnce(new Error("Temporary outage"))
      .mockResolvedValue({ job: { id: "pending", status: "running" } });
    show(detail);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole("alert")).toHaveTextContent("Temporary outage");
    expect(api.fetchWorkflowCanvas).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(api.fetchJob).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each(["canceled", "dead_letter", "succeeded"])(
    "unlocks terminal %s tasks, including malformed success results",
    async (status) => {
      const detail = unresolvedCanvas();
      assert(detail.content.nodes[0]);
      detail.content.nodes[0].data.jobId = "terminal";
      api.fetchJob.mockResolvedValue({ job: { id: "terminal", status } });
      show(detail);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "生成图片" })).toBeEnabled(),
      );
      expect(screen.getByRole("alert")).toBeInTheDocument();
    },
  );
});

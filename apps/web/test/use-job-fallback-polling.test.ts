import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StreamEvent } from "@loomic/shared";
import type { RefObject } from "react";
import { useJobFallbackPolling } from "../src/hooks/use-job-fallback-polling";
import { fetchJob, getAssetUrl } from "../src/lib/server-api";

vi.mock("../src/lib/server-api", () => ({
  fetchJob: vi.fn(),
  getAssetUrl: vi.fn(),
}));

describe("useJobFallbackPolling", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("returns a completed image job as an artifact for the canvas insertion path", async () => {
    vi.useFakeTimers();
    vi.mocked(fetchJob).mockResolvedValue({
      job: {
        id: "job-1",
        job_type: "image_generation",
        status: "succeeded",
        result: {
          asset_id: "asset-1",
          signed_url: "https://cdn.example/image.png",
          width: 640,
          height: 480,
          mime_type: "image/webp",
        },
      } as never,
    });
    const onJobSucceeded = vi.fn();
    const accessTokenRef = {
      current: "token",
    } as RefObject<string | undefined>;
    const { result, unmount } = renderHook(() =>
      useJobFallbackPolling({ onJobSucceeded, accessTokenRef }),
    );
    const timeoutEvent: StreamEvent = {
      type: "tool.completed",
      runId: "run-1",
      toolCallId: "call-1",
      toolName: "generate_image",
      output: {
        error: "Job timed out after 240s",
        jobId: "job-1",
        jobType: "image_generation",
      },
      timestamp: "2026-11-01T00:00:00.000Z",
    };

    act(() => result.current.checkForTimedOutJobs(timeoutEvent));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(fetchJob).toHaveBeenCalledWith("token", "job-1");
    expect(onJobSucceeded).toHaveBeenCalledWith("job-1", "image_generation", {
      type: "image",
      assetId: "asset-1",
      jobId: "job-1",
      url: "https://cdn.example/image.png",
      mimeType: "image/webp",
      width: 640,
      height: 480,
    });
    expect(getAssetUrl).not.toHaveBeenCalled();
    unmount();
  });

  it("keeps polling when inserting a completed image fails", async () => {
    vi.useFakeTimers();
    vi.mocked(fetchJob).mockResolvedValue({
      job: {
        id: "job-1",
        job_type: "image_generation",
        status: "succeeded",
        result: {
          asset_id: "asset-1",
          signed_url: "https://cdn.example/image.png",
          width: 640,
          height: 480,
        },
      } as never,
    });
    const onJobSucceeded = vi
      .fn()
      .mockRejectedValueOnce(new Error("image download failed"))
      .mockResolvedValueOnce(undefined);
    const accessTokenRef = {
      current: "token",
    } as RefObject<string | undefined>;
    const { result, unmount } = renderHook(() =>
      useJobFallbackPolling({ onJobSucceeded, accessTokenRef }),
    );
    const timeoutEvent: StreamEvent = {
      type: "tool.completed",
      runId: "run-1",
      toolCallId: "call-1",
      toolName: "generate_image",
      output: {
        error: "Job timed out after 240s",
        jobId: "job-1",
        jobType: "image_generation",
      },
      timestamp: "2026-11-01T00:00:00.000Z",
    };

    act(() => result.current.checkForTimedOutJobs(timeoutEvent));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(fetchJob).toHaveBeenCalledTimes(2);
    expect(onJobSucceeded).toHaveBeenCalledTimes(2);
    unmount();
  });
});

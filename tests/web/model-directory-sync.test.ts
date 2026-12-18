// @vitest-environment jsdom

import {
  modelDirectoryChannel,
  notifyModelDirectoryChanged,
  subscribeModelDirectoryChanges,
} from "@/lib/model-directory-sync";
import {
  createProviderConnection,
  deleteProviderConnection,
  fetchModelsFromTemporaryConnection,
  updateAddonSettings,
  updateProviderConnection,
  updateProviderSettings,
} from "@/lib/provider-settings-api";
import { fetchImageModels, fetchModels } from "@/lib/server-api";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

it("fans out once locally and bridges incoming messages until the last subscriber leaves", () => {
  const channels: TestChannel[] = [];
  class TestChannel extends EventTarget {
    constructor(readonly name: string) {
      super();
      channels.push(this);
    }
    postMessage = vi.fn();
    close = vi.fn();
  }
  vi.stubGlobal("BroadcastChannel", TestChannel);
  const first = vi.fn();
  const second = vi.fn();
  const removeFirst = subscribeModelDirectoryChanges(first);
  const removeSecond = subscribeModelDirectoryChanges(second);
  const [receiver] = channels;
  try {
    expect(channels).toHaveLength(1);
    if (!receiver) throw new Error("Missing broadcast receiver");
    expect(receiver.name).toBe(modelDirectoryChannel);
    notifyModelDirectoryChanged();
    expect(receiver.postMessage).toHaveBeenCalledExactlyOnceWith(null);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    receiver.dispatchEvent(new MessageEvent("message", { data: null }));
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(2);
    removeFirst();
    removeFirst();
    expect(receiver.close).not.toHaveBeenCalled();
    receiver.dispatchEvent(new MessageEvent("message", { data: null }));
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(3);
  } finally {
    removeFirst();
    removeSecond();
    removeSecond();
  }
  expect(receiver?.close).toHaveBeenCalledOnce();
  notifyModelDirectoryChanged();
  expect(first).toHaveBeenCalledTimes(2);
  expect(second).toHaveBeenCalledTimes(3);
  expect(channels[1]?.postMessage).toHaveBeenCalledOnce();
  expect(channels[1]?.close).toHaveBeenCalledOnce();
});

it("notifies after each successful write and skips previews and failures", async () => {
  vi.stubGlobal("BroadcastChannel", undefined);
  const request = vi.fn<typeof fetch>(async () => Response.json({}));
  vi.stubGlobal("fetch", request);
  const changed = vi.fn();
  const unsubscribe = subscribeModelDirectoryChanges(changed);
  const preview = {
    baseUrl: "https://fixture.invalid",
    protocol: "gemini",
    apiKey: "fixture",
  };
  try {
    await updateAddonSettings("fixture", "fixture-addon", true);
    await updateProviderConnection("fixture", "fixture-image", { models: [] });
    await createProviderConnection("fixture", {
      ...preview,
      connectionId: "fixture-image",
      providerId: "fixture",
    });
    await updateProviderSettings("fixture", []);
    await deleteProviderConnection("fixture", "fixture-image");
    expect(changed).toHaveBeenCalledTimes(5);
    await fetchModelsFromTemporaryConnection("fixture", preview);
    request.mockResolvedValueOnce(Response.json({}, { status: 400 }));
    await expect(updateProviderSettings("fixture", [])).rejects.toThrow();
    expect(changed).toHaveBeenCalledTimes(5);
  } finally {
    unsubscribe();
  }
});

it.each([
  ["image models", () => fetchImageModels(true)],
  ["agent models", () => fetchModels("fixture")],
])(
  "starts a new %s read while the previous revision is in flight",
  async (_directory, read) => {
    vi.stubGlobal("BroadcastChannel", undefined);
    let completePrevious!: (response: Response) => void;
    const request = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            completePrevious = resolve;
          }),
      )
      .mockResolvedValueOnce(Response.json({ models: [{ id: "new" }] }));
    vi.stubGlobal("fetch", request);

    const previous = read();
    const duplicate = read();
    try {
      expect(request).toHaveBeenCalledOnce();
      notifyModelDirectoryChanged();
      const next = read();
      expect(request).toHaveBeenCalledTimes(2);
      await expect(next).resolves.toEqual({ models: [{ id: "new" }] });
    } finally {
      completePrevious(Response.json({ models: [{ id: "old" }] }));
      await Promise.all([previous, duplicate]);
    }
  },
);

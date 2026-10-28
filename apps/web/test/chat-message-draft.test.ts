import { describe, expect, it } from "vitest";

import { buildChatDraft } from "../src/lib/chat-message-draft";

describe("buildChatDraft", () => {
  it("keeps generated image content while treating it as a canvas reference attachment", () => {
    const image = {
      type: "image" as const,
      assetId: "asset-1",
      url: "https://cdn.example/image.png",
      mimeType: "image/png",
      source: "generated" as const,
    };
    const draft = buildChatDraft("", [image]);

    expect(draft.contentBlocks).toEqual([image]);
    expect(draft.attachments).toEqual([
      {
        assetId: image.assetId,
        url: image.url,
        mimeType: image.mimeType,
        source: "canvas-ref",
      },
    ]);
  });
});

import { describe, expect, it } from "vitest";

import { getZhenzhenVideoModel } from "../../../../addons/zhenzhen/server/video-models.js";

describe("ZHENZHEN video model directory", () => {
  it("returns the supported MiniMax H3 OW variants with independent capability data", () => {
    const models = [
      "minimax-h3-ow-t2v",
      "minimax-h3-ow-i2v",
      "minimax-h3-ow-r2v",
      "minimax-h3-ow-t2v-fast",
      "minimax-h3-ow-i2v-fast",
      "minimax-h3-ow-r2v-fast",
    ].map((id) => getZhenzhenVideoModel(id));

    expect(models).toHaveLength(6);
    expect(models.every((model) => model !== undefined)).toBe(true);
    expect(models[0]).toMatchObject({
      capabilities: {
        textToVideo: true,
        imageToVideo: true,
        videoToVideo: true,
        audio: false,
      },
      limits: {
        allowedDurations: [5, 10, 15],
        allowedResolutions: ["480p", "720p", "1080p"],
        maxInputImages: 9,
      },
    });
  });

  it("does not infer support for unregistered upstream models", () => {
    expect(getZhenzhenVideoModel("kling-future-unknown-t2v")).toBeUndefined();
  });
});

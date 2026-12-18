import { describe, expect, it } from "vitest";
import { runCreateRequestSchema } from "../../packages/shared/src/contracts.js";
import {
  parseStoredImagePreference,
  parseStoredVideoPreference,
} from "../../packages/shared/src/media-preferences.js";

describe("media preferences", () => {
  it("reads canonical image options and ignores retired stored selections", () => {
    const image = {
      mode: "manual",
      models: ["i1"],
      params: {
        outputFormat: "jpg",
        outputCompression: 0,
        complexity: "medium",
      },
    };
    expect(parseStoredImagePreference(JSON.stringify(image))).toEqual(image);
    expect(parseStoredImagePreference('{"model":"i1"}')).toBeUndefined();
    expect(parseStoredVideoPreference('{"mode":"auto"}')).toBeUndefined();
    expect(parseStoredImagePreference("{")).toBeUndefined();
  });

  it("preserves saved automatic preferences and validates run transport parameters", () => {
    const video = {
      mode: "auto",
      models: ["v1"],
      params: { duration: 8, enableAudio: false },
    };
    expect(parseStoredVideoPreference(JSON.stringify(video))).toEqual(video);
    expect(
      runCreateRequestSchema.parse({
        sessionId: "s",
        conversationId: "c",
        prompt: "p",
        videoGenerationPreference: video,
      }).videoGenerationPreference,
    ).toEqual(video);
    expect(
      parseStoredVideoPreference(
        JSON.stringify({ ...video, params: { duration: 0 } }),
      ),
    ).toBeUndefined();
  });
});

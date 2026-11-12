import { describe, expect, it } from "vitest";
import {
  getImageDisplayDimensions,
  getVideoDisplayDimensions,
  supportedResolutions,
} from "../src/lib/media-display-dimensions";

describe("workflow media controls", () => {
  it("fits portrait and landscape media and falls back for invalid stored ratios", () => {
    expect(getImageDisplayDimensions("2:1")).toEqual({
      width: 400,
      height: 200,
    });
    expect(getImageDisplayDimensions("1:2")).toEqual({
      width: 200,
      height: 400,
    });
    expect(getImageDisplayDimensions("invalid")).toEqual({
      width: 400,
      height: 400,
    });
    expect(getVideoDisplayDimensions("16:9")).toEqual({
      width: 400,
      height: 225,
    });
    expect(getVideoDisplayDimensions("9:16")).toEqual({
      width: 225,
      height: 400,
    });
    expect(getVideoDisplayDimensions("invalid")).toEqual({
      width: 400,
      height: 225,
    });
  });
  it("offers only the provider's allowed resolutions", () => {
    expect(supportedResolutions()).toEqual(["720p"]);
    expect(
      supportedResolutions({ limits: { maxResolution: "1080p" } } as never),
    ).toEqual(["720p", "1080p"]);
    expect(
      supportedResolutions({ limits: { maxResolution: "2160p" } } as never),
    ).toEqual(["720p", "1080p", "4k"]);
    expect(
      supportedResolutions({
        limits: { allowedResolutions: ["480p", "4k", "unsupported"] },
      } as never),
    ).toEqual(["480p", "4k"]);
  });
});

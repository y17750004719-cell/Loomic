import { calculateOpenAIImageSize } from "@loomic/shared";
import { afterEach, describe, expect, it } from "vitest";
import { ZhenzhenImageProvider } from "../providers/zhenzhen/zhenzhen-adapter.js";
import {
  fromImageJobPayload,
  prepareCanonicalImageRequest,
  toImageJobPayload,
} from "./image-request-service.js";
import { OpenAIImageProvider } from "./providers/openai-image.js";
import { clearProviders, registerImageProvider } from "./providers/registry.js";

const model = "fixture/image:gpt-image-2";

describe("canonical image request preparation", () => {
  afterEach(() => clearProviders());

  function registerModel() {
    registerImageProvider(
      new OpenAIImageProvider("fixture", undefined, {
        name: "fixture/image",
        models: [
          {
            id: model,
            model: "gpt-image-2",
            displayName: "GPT Image 2",
            description: "Fixture model",
          },
        ],
      }),
    );
  }

  it("applies supported defaults and maps preset ratios to the shared pixel preset", () => {
    registerModel();

    const prepared = prepareCanonicalImageRequest({
      prompt: "A landscape",
      model,
      aspectRatio: "16:9",
      resolution: "1k",
    });

    expect(prepared.params).toMatchObject({
      aspectRatio: "16:9",
      resolution: "1k",
      quality: "high",
    });
    expect(calculateOpenAIImageSize(prepared.params)).toMatchObject({
      width: 1280,
      height: 720,
      size: "1280x720",
    });
  });

  it.each([
    "gpt-image-1",
    "gpt-image-1-mini",
    "gpt-image-1.5",
    "chatgpt-image-latest",
  ])("accepts the native exact sizes and moderation of %s", (native) => {
    const provider = new OpenAIImageProvider("fixture", undefined, {
      name: "fixture",
      models: [
        { id: native, model: native, displayName: native, description: "" },
      ],
    });
    registerImageProvider(provider);
    const input = {
      model: native,
      prompt: "A landscape",
      size: "1536x1024",
      moderation: "low",
    };
    expect(prepareCanonicalImageRequest(input).params).toMatchObject({
      size: "1536x1024",
      moderation: "low",
    });
    expect(() =>
      prepareCanonicalImageRequest({ ...input, size: "1280x720" }),
    ).toThrow("exact image size");
  });

  it("normalizes both transports to the same ZHENZHEN request without a legacy namespace", () => {
    const native = "zhenzhen-image-g-v2.6-sunburst";
    const model = `ZHENZHEN/z-image:${native}`;
    const provider = new ZhenzhenImageProvider("fixture", {
      name: "ZHENZHEN/z-image",
      models: [
        { id: model, model: native, displayName: native, description: "" },
      ],
    });
    registerImageProvider(provider);
    const image = {
      model,
      prompt: "A landscape",
      outputFormat: "webp",
      background: "transparent",
      outputCompression: 0,
      moderation: "low",
      aspectRatio: "3:2",
      resolution: "1k",
    };
    const agent = prepareCanonicalImageRequest(image);
    const queue = fromImageJobPayload({
      model,
      prompt: image.prompt,
      output_format: "webp",
      resolution: "1k",
      aspect_ratio: "3:2",
      background: "transparent",
      output_compression: 0,
      moderation: "low",
    });
    expect(queue.params).toEqual(agent.params);
    expect(toImageJobPayload(queue)).toMatchObject({
      aspect_ratio: "3:2",
      background: "transparent",
      output_compression: 0,
      moderation: "low",
    });
    expect(toImageJobPayload(queue)).not.toHaveProperty("provider_options");
  });

  it("rejects an explicitly unsupported model option", () => {
    registerModel();

    expect(() =>
      prepareCanonicalImageRequest({
        prompt: "A landscape",
        model,
        complexity: "low",
      }),
    ).toThrow("does not support complexity");
  });

  it.each([
    { ratio: "wide" },
    { custom_ratio: "16:9" },
    { api_version: "v2" },
    { provider_options: { openai: {} } },
  ])("rejects retired image job fields %j", (fields) => {
    registerModel();
    expect(() =>
      fromImageJobPayload({ prompt: "A landscape", model, ...fields }),
    ).toThrow();
  });
});

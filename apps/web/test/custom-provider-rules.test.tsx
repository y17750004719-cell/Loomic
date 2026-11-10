import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelsList } from "../src/components/models-list";
import {
  type ImageGeneratorData,
  getStoredImageOptions,
} from "../src/lib/canvas-image-generator";
import {
  calculateImageSizeForModel,
  getImageParameterChoices,
  normalizeImageOutputOptionsForModel,
  resolveImageOptionsForModel,
} from "../src/providers/image-options";
import { OpenAIImageSettings } from "../src/providers/openai/image-settings";

afterEach(cleanup);

describe("custom provider rules in settings", () => {
  const alias = {
    id: "relay/image:premium",
    model: "premium",
    capabilityModel: "gpt-image-2.6-flare",
    provider: "relay",
    displayName: "premium",
    description: "",
    optionsProvider: "openai",
    supportsOutputFormat: true,
    supportsGifAnimation: true,
  };
  it("uses reference model capabilities throughout settings without replacing the alias", () => {
    expect(getImageParameterChoices(alias.id, alias).qualities).toContain(
      "max",
    );
    expect(
      resolveImageOptionsForModel({ model: alias.id, quality: "max" }, alias)
        .quality,
    ).toBe("max");
    const value = {
      outputFormat: "webp",
      providerOptions: {
        openai: { size: "1536x864", moderation: "low", outputCompression: 80 },
      },
    };
    expect(normalizeImageOutputOptionsForModel(alias, value)).toEqual(value);
    expect(
      calculateImageSizeForModel({ model: alias.id, ...value }, alias),
    ).toMatchObject({ width: 1536, height: 864 });
    expect(alias.model).toBe("premium");
  });
  it("shows model-specific Gemini and older GPT choices", () => {
    const choices = getImageParameterChoices("relay:gemini-3.1-flash-image");
    expect(choices.resolutions).toContain("0.5k");
    expect(choices.ratios["1:8"]).toBe("1:8");
    expect(choices.qualities).toEqual([]);
    expect(getImageParameterChoices("relay:gpt-image-1.5").resolutions).toEqual(
      ["1k", "auto"],
    );
    expect(getImageParameterChoices("relay:gpt-image-1.5").ratios).toEqual({
      square: "1:1",
      portrait: "2:3",
      landscape: "3:2",
    });
  });
  it("keeps older canvas parameters editable while model metadata is loading", () => {
    const data = {
      model: alias.id,
      aspectRatio: "1:1",
      quality: "max",
      resolution: "2k",
      status: "idle",
      prompt: "",
    } as ImageGeneratorData;
    expect(getStoredImageOptions(data)).toMatchObject({
      quality: "max",
      resolution: "2k",
    });
    expect(
      getStoredImageOptions({ ...data, model: "relay:gemini-2.5-flash-image" }),
    ).toMatchObject({ resolution: "2k" });
  });
  it("offers explicit OpenAI sizes and moderation in the existing form", () => {
    const onChange = vi.fn();
    render(
      <OpenAIImageSettings model={alias} value={{}} onChange={onChange} />,
    );
    fireEvent.change(screen.getByLabelText("OpenAI 请求尺寸"), {
      target: { value: "1536x864" },
    });
    expect(onChange).toHaveBeenLastCalledWith({
      providerOptions: { openai: { size: "1536x864" } },
    });
    expect(screen.queryByLabelText("参考图保真度")).not.toBeInTheDocument();
  });
  it("shows the manually selected category in the configured model list", () => {
    render(
      <ModelsList
        models={["premium"]}
        modelRules={{ premium: { category: "image" } }}
      />,
    );
    expect(
      screen.getByRole("list", { name: "Image Models" }),
    ).toHaveTextContent("premium");
    expect(
      screen.queryByRole("list", { name: "Chat Models" }),
    ).not.toBeInTheDocument();
  });
});

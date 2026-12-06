import "@testing-library/jest-dom/vitest";
import { ZhenzhenImageSettings } from "@loomic/addon-zhenzhen/web/image-settings";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ModelsList } from "../src/components/models-list";
import {
  type ImageSettingsValue,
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
    expect(getImageParameterChoices(alias.id, alias).formats).toContain("svg");
    expect(
      resolveImageOptionsForModel({ model: alias.id, quality: "max" }, alias),
    ).toMatchObject({ quality: "max" });
    const value = {
      outputFormat: "webp" as const,
      outputCompression: 80,
      moderation: "low" as const,
      size: "1536x864",
    };
    expect(normalizeImageOutputOptionsForModel(alias, value)).toEqual(value);
    expect(
      normalizeImageOutputOptionsForModel(alias, {
        outputFormat: "webp" as const,
        size: "1536x864",
        moderation: "low",
        outputCompression: 80,
      }),
    ).toMatchObject({
      outputFormat: "webp",
      size: "1536x864",
      outputCompression: 80,
      moderation: "low",
    });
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
  it("does not leak fallback qualities into a recognized model without declared capabilities", () => {
    const seedream = {
      id: "seedream-v5.5",
      model: "seedream-v5.5",
      displayName: "Seedream 5.5",
      description: "",
      provider: "relay",
      supportsOutputFormat: true,
    };
    expect(getImageParameterChoices(seedream.id, seedream).qualities).toEqual(
      [],
    );
  });
  it("keeps Seedream choices and output state limited to its declared contract", () => {
    const model = {
      id: "seedream-v5.5",
      model: "seedream-v5.5",
      displayName: "Seedream 5.5",
      description: "",
      provider: "relay",
      optionsProvider: "openai",
      supportsOutputFormat: true,
      imageCapabilities: {
        outputFormats: ["png", "jpg"] as const,
        qualities: [],
        resolutions: ["1k", "1.5k", "2k", "auto"] as const,
        defaultResolution: "2k",
        inputModes: ["text-to-image", "image-to-image"] as const,
        maxInputImages: 10,
        maxOutputs: 1,
        backgrounds: ["auto", "opaque", "transparent"] as const,
        supportsOutputCompression: false,
        supportsCustomSize: true,
      },
    } as const;
    expect(getImageParameterChoices(model.id, model)).toMatchObject({
      formats: ["png", "jpg"],
      resolutions: ["1k", "1.5k", "2k", "auto"],
      qualities: [],
    });
    expect(
      normalizeImageOutputOptionsForModel(model, {
        quality: "high",
        outputFormat: "webp",
        outputCompression: 80,
        moderation: "low",
        background: "transparent",
      }),
    ).toEqual({ background: "transparent", outputFormat: "png" });
    expect(
      normalizeImageOutputOptionsForModel(model, { size: "2880x2880" }),
    ).not.toHaveProperty("size");
    const onChange = vi.fn();
    render(
      <OpenAIImageSettings
        model={model}
        value={{ outputFormat: "jpg" }}
        surface="canvas"
        onChange={onChange}
      />,
    );
    expect(screen.getByLabelText("OpenAI 请求尺寸")).toBeInTheDocument();
    expect(screen.getByText("背景")).toBeInTheDocument();
    expect(screen.queryByLabelText("OpenAI 内容审核")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("输出压缩")).not.toBeInTheDocument();
  });

  it("keeps native Gemini Nano capabilities separate from OpenAI quality fields", () => {
    const model = {
      id: "relay/image-gemini:nano-banana-2.1",
      model: "nano-banana-2.1",
      displayName: "Nano Banana 2.1",
      description: "",
      provider: "relay/image-gemini",
      optionsProvider: "gemini",
      imageCapabilities: {
        outputFormats: ["png"],
        qualities: [],
        resolutions: ["1k", "2k", "4k", "auto"],
        defaultResolution: "1k",
        requestFields: ["aspectRatio", "imageSize"],
        inputModes: ["text-to-image", "image-to-image"],
        maxInputImages: 14,
        maxOutputs: 1,
      },
    } as const;
    const choices = getImageParameterChoices(model.id, model);
    expect(choices.resolutions).toEqual(["1k", "2k", "4k", "auto"]);
    expect(choices.ratios.wide).toBe("16:9");
    expect(choices.qualities).toEqual([]);
  });
  it("uses OpenAI protocol metadata for Nano fields even when its model is Gemini-branded", () => {
    const model = {
      id: "relay/image:gemini-3-pro-image-preview",
      model: "gemini-3-pro-image-preview",
      displayName: "Nano Banana Pro",
      description: "",
      provider: "relay",
      optionsProvider: "openai",
      imageCapabilities: {
        outputFormats: [],
        qualities: ["auto", "low", "medium", "high"],
        resolutions: ["auto"],
        requestFields: ["aspect_ratio", "quality"],
        inputModes: ["text-to-image", "image-to-image"],
        maxOutputs: 1,
      },
    } as const;
    expect(getImageParameterChoices(model.id, model).ratios.wide).toBe("16:9");
    expect(getImageParameterChoices(model.id, model).qualities).toEqual([
      "auto",
      "low",
      "medium",
      "high",
    ]);
    expect(
      normalizeImageOutputOptionsForModel(model, { quality: "max" }),
    ).toEqual({ quality: "high" });
    expect(
      resolveImageOptionsForModel(
        {
          model: model.id,
          aspectRatio: "16:9",
          resolution: "auto",
          quality: "high",
        },
        model,
      ),
    ).toMatchObject({
      aspectRatio: "16:9",
      resolution: "auto",
      quality: "high",
    });
  });
  it("gates ZHENZHEN SVG choices to text-to-image mode", () => {
    const model = {
      id: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare",
      model: "ZHENZHEN/z-image:zhenzhen-image-g-v2.6-flare",
      displayName: "G v2.6 Flare",
      description: "",
      provider: "zhenzhen",
      optionsProvider: "zhenzhen",
      supportsOutputFormat: true,
      supportsGifAnimation: true,
      supportsSvgOutput: true,
    };
    expect(
      getImageParameterChoices(model.id, model, "text-to-image").formats,
    ).toContain("svg");
    expect(
      getImageParameterChoices(model.id, model, "image-to-image").formats,
    ).not.toContain("svg");
  });
  it("offers explicit OpenAI sizes and moderation in the existing form", () => {
    const onChange = vi.fn();
    render(
      <OpenAIImageSettings model={alias} value={{}} onChange={onChange} />,
    );
    fireEvent.change(screen.getByLabelText("OpenAI 请求尺寸"), {
      target: { value: "1536x864" },
    });
    expect(onChange).toHaveBeenLastCalledWith({ size: "1536x864" });
    fireEvent.click(
      within(screen.getByRole("group", { name: "OpenAI 内容审核" })).getByRole(
        "button",
        { name: "较宽松" },
      ),
    );
    expect(onChange).toHaveBeenLastCalledWith({ moderation: "low" });
    expect(screen.queryByLabelText("参考图保真度")).not.toBeInTheDocument();
  });
  it("keeps SVG model and reasoning settings in the shared output options", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <OpenAIImageSettings
        model={alias}
        value={{ outputFormat: "svg" }}
        onChange={onChange}
      />,
    );
    fireEvent.change(screen.getByLabelText("SVG 模型"), {
      target: { value: "gpt-5.4-mini" },
    });
    expect(onChange).toHaveBeenLastCalledWith({
      outputFormat: "svg",
      svg: { model: "gpt-5.4-mini" },
    });
    rerender(
      <OpenAIImageSettings
        model={alias}
        value={{ outputFormat: "svg", svg: { model: "gpt-5.4-mini" } }}
        onChange={onChange}
      />,
    );
    fireEvent.change(screen.getByLabelText("SVG 推理强度"), {
      target: { value: "high" },
    });
    expect(onChange).toHaveBeenLastCalledWith({
      outputFormat: "svg",
      svg: { model: "gpt-5.4-mini", reasoning: { effort: "high" } },
    });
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

it.each(["openai", "zhenzhen"] as const)(
  "edits canonical %s size and clears it",
  (provider) => {
    const native =
      provider === "openai" ? "gpt-image-1.5" : "zhenzhen-image-g-v2.6-flare";
    const model = {
      id: provider === "openai" ? native : `ZHENZHEN/z-image:${native}`,
      model: native,
      provider,
      displayName: native,
      description: "",
      optionsProvider: provider,
      supportsOutputFormat: true,
    };
    const Settings =
      provider === "openai" ? OpenAIImageSettings : ZhenzhenImageSettings;
    const update = vi.fn();
    function Harness() {
      const [value, setValue] = useState<ImageSettingsValue>({
        size: "1024x1024",
        ...(provider === "openai" ? { inputFidelity: "high" } : {}),
      });
      const normalized = normalizeImageOutputOptionsForModel(
        model,
        value,
        "image-to-image",
      );
      return (
        <Settings
          model={model}
          value={normalized}
          {...(provider === "openai"
            ? { mode: "image-to-image" as const }
            : {})}
          onChange={(next) => {
            update(next);
            setValue(next);
          }}
        />
      );
    }
    render(<Harness />);
    const size = screen.getByLabelText(
      provider === "openai" ? "OpenAI 请求尺寸" : "ZHENZHEN 指定尺寸",
    );
    expect(size).toHaveValue("1024x1024");
    fireEvent.change(size, { target: { value: "" } });
    expect(update.mock.lastCall?.[0]).not.toHaveProperty("providerOptions");
    expect(update.mock.lastCall?.[0].size).toBeUndefined();
    fireEvent.change(size, { target: { value: "auto" } });
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ resolution: "auto" }),
    );
    fireEvent.change(size, { target: { value: "3:2" } });
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ aspectRatio: "3:2", size: undefined }),
    );
    fireEvent.change(size, { target: { value: "1536x1024" } });
    expect(update).toHaveBeenLastCalledWith(
      expect.objectContaining({ size: "1536x1024" }),
    );
    if (provider === "openai") {
      const fidelity = within(
        screen.getByRole("group", { name: "参考图保真度" }),
      );
      expect(fidelity.getByRole("button", { name: "高" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      fireEvent.click(fidelity.getByRole("button", { name: "默认" }));
      expect(update.mock.lastCall?.[0].inputFidelity).toBeUndefined();
    }
  },
);

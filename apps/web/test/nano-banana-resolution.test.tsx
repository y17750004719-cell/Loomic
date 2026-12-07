import "@testing-library/jest-dom/vitest";
import { ImageGenerationSettingsForm } from "@/components/canvas/image-generation-settings-form";
import { ImageModelPreferencePopover } from "@/components/image-model-preference";
import { type ImageModelInfo, fetchImageModels } from "@/lib/server-api";
import {
  calculateImageSizeForModel,
  getImageParameterChoices,
  normalizeWorkflowImageSettings,
} from "@/providers/image-options";
import {
  getGeminiImageCapabilities,
  getOpenAIImageCapabilities,
} from "@loomic/shared";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/lib/server-api", () => ({ fetchImageModels: vi.fn() }));

function catalogModels(native: string, displayName: string) {
  const catalogModel = {
    model: "vendor-nano",
    capabilityModel: native,
    description: "",
    provider: "relay",
  };
  return {
    openai: {
      ...catalogModel,
      id: `relay/images:vendor-${native}`,
      displayName: `OpenAI ${displayName}`,
      optionsProvider: "openai",
      imageCapabilities: getOpenAIImageCapabilities(native).imageCapabilities,
    },
    gemini: {
      ...catalogModel,
      id: `relay/gemini:vendor-${native}`,
      displayName: `Gemini ${displayName}`,
      optionsProvider: "gemini",
      imageCapabilities: {
        ...getGeminiImageCapabilities(native),
        outputFormats: ["png"],
        qualities: [],
        inputModes: ["text-to-image", "image-to-image"],
        maxOutputs: 1,
      },
    },
  } satisfies Record<string, ImageModelInfo>;
}

const nano21 = catalogModels("gemini-nano-banana-2.1", "Nano 2.1");
const pro = catalogModels("nano-banana-pro", "Nano Pro");
const older = {
  ...nano21.openai,
  id: "relay/images:nano-banana-2",
  model: "nano-banana-2",
  capabilityModel: "nano-banana-2",
  displayName: "OpenAI Nano 2",
  imageCapabilities:
    getOpenAIImageCapabilities("nano-banana-2").imageCapabilities,
};
const preferenceKey = "loomic:image-model-preference";

afterEach(() => {
  cleanup();
  localStorage.removeItem(preferenceKey);
});

function CanvasSettings({ model }: { model: ImageModelInfo }) {
  const [resolution, setResolution] = useState(
    normalizeWorkflowImageSettings(model.id, model, {}, "text-to-image")
      .resolution ?? "",
  );
  const noop = () => {};
  return (
    <ImageGenerationSettingsForm
      currentModel={model}
      choices={getImageParameterChoices(model.id, model)}
      ratio="wide"
      resolution={resolution}
      customRatio=""
      sizeError={null}
      dimensions={calculateImageSizeForModel(
        { model: model.id, aspectRatio: "16:9", resolution },
        model,
      )}
      quality="high"
      thinkingLevel="medium"
      outputFormat={undefined}
      outputOptions={{}}
      imageMode="text-to-image"
      handleResolutionChange={setResolution}
      handleAspectRatioChange={noop}
      handleCustomRatioChange={noop}
      handleQualityChange={noop}
      handleThinkingLevelChange={noop}
      handleOutputFormatChange={noop}
      handleOutputOptionsChange={noop}
    />
  );
}

const tier = (name: string) =>
  screen.getByRole("button", { name: `清晰度 ${name}` });

it.each([
  [nano21.openai, "自动", "2048", "1152"],
  [nano21.gemini, "1K", "2752", "1536"],
  [pro.openai, "自动", "2048", "1152"],
  [pro.gemini, "2K", "2752", "1536"],
] as const)(
  "shows the catalog tiers and preview dimensions for $displayName",
  async (model, defaultTier, width, height) => {
    const user = userEvent.setup();
    render(<CanvasSettings model={model} />);
    expect(tier(defaultTier)).toHaveAttribute("aria-pressed", "true");
    for (const value of ["1K", "2K", "4K", "自动"])
      expect(tier(value)).toBeEnabled();
    await user.click(tier("2K"));
    expect(screen.getByLabelText("宽度")).toHaveValue(width);
    expect(screen.getByLabelText("高度")).toHaveValue(height);
    await user.click(tier("自动"));
    expect(screen.getByLabelText("宽度")).toHaveValue("auto");
    expect(screen.getByLabelText("高度")).toHaveValue("auto");
  },
);

it.each([nano21, pro])(
  "uses $openai.displayName catalog tiers in chat and clears unsupported tiers on model switch",
  async ({ openai, gemini }) => {
    const user = userEvent.setup();
    vi.mocked(fetchImageModels).mockResolvedValue({
      models: [openai, gemini, older],
    });
    localStorage.setItem(
      preferenceKey,
      JSON.stringify({
        mode: "manual",
        models: [openai.id],
        params: { resolution: "auto" },
      }),
    );
    function ChatPreference() {
      const anchorRef = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button type="button" ref={anchorRef}>
            偏好
          </button>
          <ImageModelPreferencePopover
            open
            onClose={() => {}}
            anchorRef={anchorRef}
          />
        </>
      );
    }
    render(<ChatPreference />);
    const trigger = screen.getByRole("button", { name: "模型" });
    await waitFor(() => expect(trigger).toHaveTextContent(openai.displayName));
    async function selectModel(model: ImageModelInfo) {
      await user.click(trigger);
      await user.click(
        await screen.findByRole("button", { name: model.displayName }),
      );
    }
    expect(tier("自动")).toHaveAttribute("aria-pressed", "true");
    for (const model of [openai, gemini]) {
      await selectModel(model);
      for (const value of ["1K", "2K", "4K", "自动"])
        expect(tier(value)).toBeEnabled();
      await user.click(tier("2K"));
      expect(tier("2K")).toHaveAttribute("aria-pressed", "true");
    }
    await selectModel(older);
    expect(
      screen.queryByRole("button", { name: "清晰度 2K" }),
    ).not.toBeInTheDocument();
    expect(tier("自动")).toHaveAttribute("aria-pressed", "true");
    expect(
      JSON.parse(localStorage.getItem(preferenceKey) ?? "{}").params,
    ).not.toHaveProperty("resolution");
  },
);

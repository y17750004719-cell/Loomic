import "@testing-library/jest-dom/vitest";
import {
  ProviderLogo,
  type ProviderLogoId,
  resolveProviderLogoId,
} from "@/components/ui/motif/provider-logo";
import { ProviderModelLogo } from "@/components/ui/motif/provider-model-logo";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

const ids = [
  "alibaba",
  "anthropic",
  "bfl",
  "bytedance",
  "deepseek",
  "gemini",
  "google",
  "groq",
  "kling",
  "luma",
  "meta",
  "minimax",
  "mistral",
  "moonshot",
  "ollama",
  "openai",
  "openrouter",
  "perplexity",
  "pika",
  "qwen",
  "runway",
  "xai",
  "zhipu",
] satisfies ProviderLogoId[];

afterEach(cleanup);

it("renders all 23 inline logos and scopes all 27 gradient definitions per instance", () => {
  const { container } = render(
    <>
      {ids.map((id) => (
        <ProviderLogo provider={id} key={id} />
      ))}
      {ids.map((id) => (
        <ProviderLogo provider={id} key={`second-${id}`} />
      ))}
    </>,
  );
  const marks = container.querySelectorAll("svg[data-provider-logo]");
  expect(marks).toHaveLength(46);
  for (const id of ids) {
    expect(
      container.querySelectorAll(
        `svg[data-provider-logo="${id}"][aria-hidden="true"]`,
      ),
    ).toHaveLength(2);
  }
  const gradients = Array.from(
    container.querySelectorAll("linearGradient, radialGradient"),
    ({ id }) => id,
  );
  expect(gradients).toHaveLength(54);
  expect(new Set(gradients).size).toBe(54);
  for (const svg of marks) {
    const svgIds = Array.from(svg.querySelectorAll("[id]"), ({ id }) => id);
    for (const element of svg.querySelectorAll('[fill^="url(#"]')) {
      expect(svgIds).toContain(element.getAttribute("fill")?.slice(5, -1));
    }
  }
});

it.each([
  [" Chat_GPT ", "openai"],
  ["Claude", "anthropic"],
  ["google-genai", "google"],
  ["Gemini", "gemini"],
  ["deepseek-official", "deepseek"],
  ["Seedream", "bytedance"],
  ["Byte-Dance", "bytedance"],
  ["Kwai", "kling"],
  ["Hailuo", "minimax"],
  ["Black Forest Labs", "bfl"],
  ["RunwayML", "runway"],
  ["DashScope", "qwen"],
  ["Aliyun", "alibaba"],
  [" Open_Router ", "openrouter"],
  ["ZHENZHEN", null],
  ["constructor", null],
])("resolves provider alias %s to %s", (provider, expected) => {
  expect(resolveProviderLogoId(provider)).toBe(expected);
});

it.each([
  ["gpt-6", "openai"],
  ["o3-mini", "openai"],
  ["Claude-sonnet", "anthropic"],
  ["nano-banana-pro", "gemini"],
  ["veo-3", "google"],
  ["deepseek-r1", "deepseek"],
  ["seedream-v5", "bytedance"],
  ["seedance-2", "bytedance"],
  ["kling-3", "kling"],
  ["minimax-hailuo", "minimax"],
  ["flux.2", "bfl"],
  ["gen-4.5", "runway"],
  ["wan2.6", "qwen"],
  ["grok-3", "xai"],
  ["glm-5", "zhipu"],
  ["kimi-k2", "moonshot"],
])("infers relay model %s as %s when enabled", (model, expected) => {
  const hint = {
    provider: "beeapi",
    model: `beeapi/relay:upstream/${model}`,
    protocol: "openai-image",
  };
  expect(resolveProviderLogoId(hint)).toBeNull();
  expect(
    resolveProviderLogoId(hint, {
      inferFromModel: true,
      inferFromProtocol: true,
    }),
  ).toBe(expected);
});

it.each([
  ["dola-seedream-5.5-i2i", "bytedance"],
  ["seedream-v5.5/layer-decomposition", "bytedance"],
  ["seedream-v5.5", "bytedance"],
  ["zhenzhen-image-nb-3", "gemini"],
  ["zhenzhen-image-g-v2.6-flare", "openai"],
])("infers the catalog brand for %s", (model, expected) => {
  expect(
    resolveProviderLogoId(
      { provider: "relay", model },
      { inferFromModel: true },
    ),
  ).toBe(expected);
});

it("prefers an explicit brand, supports opted-in protocol inference and renders safe fallbacks", () => {
  expect(
    resolveProviderLogoId(
      {
        provider: "google",
        providerId: "Open AI",
        protocol: "gemini",
        model: "claude",
      },
      { inferFromModel: true, inferFromProtocol: true },
    ),
  ).toBe("openai");
  expect(
    resolveProviderLogoId(
      { provider: "custom-relay", protocol: "gemini" },
      { inferFromProtocol: true },
    ),
  ).toBe("gemini");
  expect(
    resolveProviderLogoId(
      { provider: "custom-addon", protocol: "custom-addon" },
      { inferFromProtocol: true },
    ),
  ).toBeNull();
  const { container, rerender } = render(
    <ProviderLogo provider="custom-addon" />,
  );
  expect(container.querySelector("svg.lucide-cpu")).toBeInTheDocument();
  rerender(<ProviderLogo provider="custom-addon" fallback="initial" />);
  expect(container).toHaveTextContent("C");
  rerender(<ProviderLogo provider="custom-addon" fallback={null} />);
  expect(container).toBeEmptyDOMElement();
});

it("replaces a broken catalog image with the inferred vector logo", () => {
  const model = {
    id: "change2pro/image:seedream-5",
    provider: "change2pro",
    iconUrl: "/model-icon.png",
  };
  const { container, rerender } = render(<ProviderModelLogo model={model} />);
  const image = container.querySelector("img");
  expect(image).toHaveAttribute("src", "/model-icon.png");
  if (!image) throw new Error("Missing catalog image");
  fireEvent.error(image);
  expect(
    container.querySelector('svg[data-provider-logo="bytedance"]'),
  ).toBeInTheDocument();
  rerender(
    <ProviderModelLogo model={{ ...model, iconUrl: "/new-icon.png" }} />,
  );
  expect(container.querySelector("img")).toHaveAttribute(
    "src",
    "/new-icon.png",
  );
});

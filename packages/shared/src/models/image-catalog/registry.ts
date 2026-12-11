import type { ImageModelCapabilities } from "../../image-generation.js";
import {
  GPT_IMAGE_PROFILES,
  legacyGptImageHints,
} from "./families/gpt-image.js";
import {
  GENERIC_GEMINI_IMAGE_FALLBACK,
  NANO_BANANA_IMAGE_PROFILES,
  isNanoBanana3Model,
  isNanoBananaModel,
  legacyGeminiSizeStrategy,
} from "./families/nano-banana.js";
import { SEEDREAM_IMAGE_PROFILES } from "./families/seedream.js";
import type {
  ImageCatalogProtocol,
  ImageCatalogResolveOptions,
  ImageModelProfile,
  NormalizedModelRef,
} from "./types.js";

export { GENERIC_GEMINI_IMAGE_FALLBACK };

export const IMAGE_MODEL_CATALOG: readonly ImageModelProfile[] = [
  ...SEEDREAM_IMAGE_PROFILES,
  ...NANO_BANANA_IMAGE_PROFILES,
  ...GPT_IMAGE_PROFILES,
];

export const GENERIC_OPENAI_IMAGE_FALLBACK = {
  id: "generic-openai-image",
  family: "generic",
  defaultProtocol: "openai",
  match: () => false,
  capabilities: {
    outputFormats: [],
    qualities: [],
    resolutions: ["1k", "2k", "4k", "auto"],
    defaultResolution: "2k",
    inputModes: [],
    maxInputImages: 1,
    maxOutputs: 1,
    supportsCustomSize: false,
  },
  sizeStrategy: { kind: "standard-grid" },
  openaiWire: {
    framing: "size",
    providerAspectRatio: "size-auto",
    inputTransport: "edits-multipart",
    inputImageEncoding: "multipart-raster",
    rejectSvgInput: true,
    legacyFallbackWireQuality: "high",
  },
} as const satisfies ImageModelProfile;

export function normalizeCatalogModelName(raw: string): NormalizedModelRef {
  const afterColon = raw
    .slice(raw.lastIndexOf(":") + 1)
    .trim()
    .toLowerCase();
  const leaf = afterColon.slice(afterColon.lastIndexOf("/") + 1).trim();
  return { raw, afterColon, leaf };
}

export function resolveImageModelProfile(
  model: string,
): ImageModelProfile | undefined {
  const ref = normalizeCatalogModelName(model);
  return IMAGE_MODEL_CATALOG.find(({ match }) => match(ref));
}

export function resolveImageModelView(
  model: string,
  protocol?: ImageCatalogProtocol,
  options?: ImageCatalogResolveOptions,
) {
  const ref = normalizeCatalogModelName(model);
  const matched =
    options?.profile ?? IMAGE_MODEL_CATALOG.find(({ match }) => match(ref));
  const selectedProtocol = protocol ?? matched?.defaultProtocol ?? "openai";
  const fallback: ImageModelProfile =
    selectedProtocol === "gemini"
      ? GENERIC_GEMINI_IMAGE_FALLBACK
      : GENERIC_OPENAI_IMAGE_FALLBACK;
  const profile =
    matched &&
    (selectedProtocol === matched.defaultProtocol ||
      (selectedProtocol === "gemini" ? matched.geminiWire : matched.openaiWire))
      ? matched
      : fallback;
  const override = profile.protocolOverrides?.[selectedProtocol];
  let capabilities = { ...profile.capabilities };
  for (const field of override?.omitCapabilities ?? [])
    delete capabilities[field];
  Object.assign(
    capabilities,
    override?.capabilities,
    profile.dynamicCapabilities?.(ref, selectedProtocol),
  );
  if (
    selectedProtocol === "gemini" &&
    options?.isOfficialGoogle &&
    profile.geminiWire?.advancedRequiresRelay
  ) {
    const {
      backgrounds,
      transparentBackground,
      svg,
      nativeUpscale,
      ...raster
    } = capabilities;
    capabilities = {
      ...raster,
      outputFormats: raster.outputFormats.filter((format) => format !== "svg"),
      requestFields: raster.requestFields?.filter(
        (field) => field !== "background" && field !== "task",
      ),
    };
  }
  for (const field of Object.keys(
    capabilities,
  ) as (keyof ImageModelCapabilities)[])
    if (capabilities[field] === undefined) delete capabilities[field];
  return {
    profile,
    protocol: selectedProtocol,
    capabilities,
    sizeStrategy: override?.sizeStrategy ?? profile.sizeStrategy,
    openaiWire: profile.openaiWire ?? GENERIC_OPENAI_IMAGE_FALLBACK.openaiWire,
    geminiWire: profile.geminiWire ?? GENERIC_GEMINI_IMAGE_FALLBACK.geminiWire,
  };
}

export function resolveLegacyGeminiImageModelView(model: string) {
  const view = resolveImageModelView(model, "gemini");
  return {
    ...view,
    sizeStrategy: legacyGeminiSizeStrategy(model, view.sizeStrategy),
  };
}

export function resolveLegacyOpenAIImageModelView(model: string) {
  const view = resolveImageModelView(model, "openai");
  const ref = normalizeCatalogModelName(model);
  if (
    view.profile.family === "nano-banana" &&
    !isNanoBanana3Model(ref) &&
    !isNanoBananaModel(ref)
  ) {
    return resolveImageModelView(model, "openai", {
      profile: GENERIC_OPENAI_IMAGE_FALLBACK,
    });
  }
  if (view.openaiWire.legacyFallbackWireQuality) {
    return {
      ...view,
      capabilities: { ...view.capabilities, ...legacyGptImageHints(ref) },
    };
  }
  return view;
}

export function resolveImageCapabilitiesForProtocol(
  model: string,
  protocol?: ImageCatalogProtocol,
  options?: ImageCatalogResolveOptions,
): ImageModelCapabilities {
  const view = resolveImageModelView(model, protocol, options);
  const providerAspectRatio =
    view.protocol === "gemini"
      ? view.geminiWire.providerAspectRatio
      : view.openaiWire.providerAspectRatio;
  return providerAspectRatio && providerAspectRatio !== "none"
    ? { ...view.capabilities, providerAspectRatio }
    : view.capabilities;
}

export function resolveOpenAIWireSpec(model: string) {
  return resolveImageModelView(model, "openai").openaiWire;
}

export function resolveGeminiWireSpec(model: string) {
  return resolveImageModelView(model, "gemini").geminiWire;
}

export function resolveImageSizeStrategy(
  model: string,
  protocol?: ImageCatalogProtocol,
) {
  return resolveImageModelView(model, protocol).sizeStrategy;
}

import {
  type ConnectionCustomData,
  type ImageGenerationOptions,
  type ImageOutputOptions,
  mediaConnectionData,
  normalizeLegacyImageOutputOptions,
  parseImageRatio,
} from "@loomic/shared";
import {
  getImageParameterChoices,
  resolveImageOptionsForModel,
} from "../providers/image-options";
import { getViewportCenter } from "./canvas-elements";
import type { ExcalidrawApi, ExcalidrawElement } from "./excalidraw-types";

export type ImageGeneratorStatus =
  | "idle"
  | "generating"
  | "completed"
  | "error";

export type { ImageOutputFormat } from "@loomic/shared";

export type ImageGeneratorReferenceInput =
  | string
  | { connectionId: string }
  | { assetId: string; dataUrl?: string };

export type PersistedImageGeneratorReference = { id: string } & (
  | { assetId: string; connectionId?: never }
  | { connectionId: string; assetId?: never }
);

export type ImageGeneratorData = ConnectionCustomData &
  ImageOutputOptions & {
    type: "image-generator";
    status: ImageGeneratorStatus;
    prompt: string;
    model: string;
    aspectRatio: string;
    quality: string;
    ratio?: string;
    resolution?: string;
    customRatio?: string;
    apiVersion?: "v2";
    inputImages?: string[];
    referenceImages?: PersistedImageGeneratorReference[];
    errorMessage?: string;
  };

function generateId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

/**
 * Get display dimensions for an aspect ratio, scaled to fit nicely on canvas.
 * Canvas display size is smaller than actual generation size.
 */
export function getDisplayDimensions(
  aspectRatio: string,
  displayMaxSize = 400,
): { width: number; height: number } {
  let ratio = 1;
  try {
    ratio = parseImageRatio(aspectRatio);
  } catch {
    /* Older canvases may contain invalid ratios. */
  }
  const dims = { w: ratio, h: 1 };
  const scale = Math.min(displayMaxSize / dims.w, displayMaxSize / dims.h);
  return {
    width: Math.round(dims.w * scale),
    height: Math.round(dims.h * scale),
  };
}

/** Convert stored canvas settings once; legacy names never cross the API boundary. */
export function getStoredImageOptions(data: ImageGeneratorData) {
  const preset = Object.entries(
    getImageParameterChoices(data.model).ratios,
  ).find(([, value]) => value === data.aspectRatio)?.[0];
  const legacyResolution: Record<string, string> = {
    standard: "1k",
    hd: "2k",
    ultra: "4k",
  };
  const quality = ["auto", "low", "medium", "high"].includes(data.quality)
    ? (data.quality as NonNullable<ImageGenerationOptions["quality"]>)
    : undefined;
  const saved = {
    model: data.model,
    outputFormat: data.outputFormat,
    resolution: data.resolution ?? legacyResolution[data.quality],
    quality:
      data.quality === "xhigh" || data.quality === "max"
        ? data.quality
        : quality,
  };
  let resolved: ReturnType<typeof resolveImageOptionsForModel>;
  try {
    resolved = resolveImageOptionsForModel(saved);
  } catch {
    // Keep older canvas parameters editable until model metadata arrives.
    resolved = {
      ...resolveImageOptionsForModel({ model: data.model }),
      ...(saved.resolution ? { resolution: saved.resolution } : {}),
      ...(saved.quality ? { quality: saved.quality } : {}),
    };
  }
  return {
    ...resolved,
    ratio: data.ratio ?? preset ?? "custom",
    customRatio: data.customRatio ?? data.aspectRatio,
    aspectRatio: data.aspectRatio,
  };
}

/**
 * Create an Excalidraw rectangle element that serves as an image generator placeholder.
 */
export function createImageGeneratorElement(
  api: {
    getAppState: ExcalidrawApi["getAppState"];
    getSceneElements: ExcalidrawApi["getSceneElements"];
    updateScene: ExcalidrawApi["updateScene"];
  },
  options?: ImageGenerationOptions & { model?: string },
): string {
  const resolved = resolveImageOptionsForModel(options ?? {});
  const aspectRatio = resolved.aspectRatio;
  const { width, height } = getDisplayDimensions(aspectRatio);
  const center = getViewportCenter(api.getAppState());

  const customData: ImageGeneratorData = {
    ...mediaConnectionData("image"),
    type: "image-generator",
    status: "idle",
    prompt: "",
    model: options?.model ?? "change2pro/image-openai:gpt-image-2",
    ...resolved,
    apiVersion: "v2",
  };

  const id = generateId();
  const element: ExcalidrawElement = {
    type: "rectangle",
    id,
    x: center.x - width / 2,
    y: center.y - height / 2,
    width,
    height,
    angle: 0,
    strokeColor: "#D1D5DB",
    backgroundColor: "#F3F4F6",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    roundness: { type: 3 },
    boundElements: null,
    frameId: null,
    index: null,
    seed: Math.floor(Math.random() * 2_000_000_000),
    version: 1,
    versionNonce: Math.floor(Math.random() * 2_000_000_000),
    isDeleted: false,
    updated: Date.now(),
    link: null,
    locked: false,
    customData,
  };

  api.updateScene({
    elements: [...api.getSceneElements(), element],
    appState: { selectedElementIds: { [id]: true } },
    captureUpdate: "IMMEDIATELY",
  });

  return id;
}

/**
 * Check if an Excalidraw element is an image-generator placeholder.
 */
export function isImageGeneratorElement(
  element: ExcalidrawElement,
): element is ExcalidrawElement & { customData: ImageGeneratorData } {
  return element?.customData?.type === "image-generator";
}

/**
 * Get the image-generator data from an element, or null if not an image-generator.
 */
export function getImageGeneratorData(
  element: ExcalidrawElement,
): ImageGeneratorData | null {
  if (!isImageGeneratorElement(element)) return null;
  const data = element.customData as ImageGeneratorData;
  return data.model === "change2pro/image-openai:gpt-image-2.5"
    ? { ...data, model: "change2pro/image-openai:gpt-image-2" }
    : data;
}

/**
 * Update the customData of an image-generator element.
 */
export function updateImageGeneratorElement(
  api: {
    getSceneElements: ExcalidrawApi["getSceneElements"];
    updateScene: ExcalidrawApi["updateScene"];
  },
  elementId: string,
  updates: Partial<ImageGeneratorData>,
  captureUpdate: "IMMEDIATELY" | "EVENTUALLY" = "IMMEDIATELY",
): void {
  const elements = api.getSceneElements().map((el) => {
    if (el.id !== elementId || !isImageGeneratorElement(el)) return el;
    return {
      ...el,
      customData: {
        ...(normalizeLegacyImageOutputOptions(
          el.customData,
        ) as ImageGeneratorData),
        ...updates,
      },
      version: ((el.version as number | undefined) ?? 1) + 1,
      versionNonce: Math.floor(Math.random() * 2_000_000_000),
      updated: Date.now(),
    };
  });
  api.updateScene({ elements, captureUpdate });
}

/**
 * Resize an image-generator element when aspect ratio changes.
 */
export function resizeImageGeneratorElement(
  api: {
    getSceneElements: ExcalidrawApi["getSceneElements"];
    updateScene: ExcalidrawApi["updateScene"];
  },
  elementId: string,
  aspectRatio: string,
): void {
  const { width, height } = getDisplayDimensions(aspectRatio);
  const elements = api.getSceneElements().map((el) => {
    if (el.id !== elementId) return el;
    // Keep center position, adjust size
    const cx = el.x + el.width / 2;
    const cy = el.y + el.height / 2;
    return {
      ...el,
      x: cx - width / 2,
      y: cy - height / 2,
      width,
      height,
      customData: { ...el.customData, aspectRatio },
      version: (typeof el.version === "number" ? el.version : 1) + 1,
      versionNonce: Math.floor(Math.random() * 2_000_000_000),
      updated: Date.now(),
    };
  });
  api.updateScene({ elements, captureUpdate: "IMMEDIATELY" });
}

/**
 * Delete an image-generator element from the canvas.
 */
export function deleteImageGeneratorElement(
  api: {
    getSceneElements: ExcalidrawApi["getSceneElements"];
    updateScene: ExcalidrawApi["updateScene"];
  },
  elementId: string,
): void {
  const elements = api.getSceneElements().map((el) => {
    if (el.id !== elementId) return el;
    return { ...el, isDeleted: true };
  });
  api.updateScene({ elements, captureUpdate: "IMMEDIATELY" });
}

export function getStoredImageOutputOptions(
  data: ImageGeneratorData,
): ImageOutputOptions {
  const value = normalizeLegacyImageOutputOptions(data) as ImageOutputOptions;
  return {
    outputFormat: value.outputFormat,
    providerOptions: value.providerOptions,
  };
}

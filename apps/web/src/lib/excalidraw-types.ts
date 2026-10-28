import type { ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";

/** Fields used by the canvas application from an Excalidraw scene element. */
export type ExcalidrawElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean;
  fileId?: string | null;
  link?: string | null;
  text?: string;
  customData?: {
    title?: string;
    label?: string;
    source?: string;
    type?: string;
    storageUrl?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

export type ExcalidrawAppState = {
  width: number;
  height: number;
  scrollX: number;
  scrollY: number;
  zoom: { value: number };
  activeTool: { type: string };
  selectedElementIds?: Record<string, boolean>;
  selectionElement?: Pick<
    ExcalidrawElement,
    "x" | "y" | "width" | "height"
  > | null;
  viewBackgroundColor?: string;
  gridModeEnabled?: boolean;
};

export type ExcalidrawFile = {
  id: string;
  dataURL: string;
  mimeType: string;
  created: number;
  [key: string]: unknown;
};

export type ExcalidrawApi = {
  addFiles: (files: ExcalidrawFile[]) => void;
  getAppState: () => ExcalidrawAppState;
  getFiles: () => Record<string, ExcalidrawFile>;
  getSceneElements: () => readonly ExcalidrawElement[];
  updateScene: (scene: {
    elements?: readonly ExcalidrawElement[];
    appState?: Partial<ExcalidrawAppState>;
    files?: Record<string, ExcalidrawFile>;
    captureUpdate?: string;
  }) => void;
  onChange: (
    callback: (
      elements: readonly ExcalidrawElement[],
      appState: ExcalidrawAppState,
    ) => void,
  ) => () => void;
  setActiveTool: (tool: { type: string }) => void;
  scrollToContent: (...args: unknown[]) => void;
};

/** JSON shape stored by the server before Excalidraw restores it. */
export type PersistedCanvasContent = {
  elements: unknown[];
  appState: Record<string, unknown>;
  files: Record<string, Record<string, unknown>>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Keep malformed rows out of the Excalidraw scene at the server boundary. */
export function parseCanvasElements(value: unknown): ExcalidrawElement[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (element): element is ExcalidrawElement =>
      isRecord(element) &&
      typeof element.id === "string" &&
      typeof element.type === "string" &&
      typeof element.x === "number" &&
      typeof element.y === "number" &&
      typeof element.width === "number" &&
      typeof element.height === "number",
  );
}

/** Converts server JSON at the Excalidraw component boundary. */
export function toExcalidrawInitialData(
  content: PersistedCanvasContent,
): ExcalidrawInitialDataState {
  return {
    elements:
      content.elements as unknown as ExcalidrawInitialDataState["elements"],
    appState:
      content.appState as unknown as ExcalidrawInitialDataState["appState"],
    files: content.files as unknown as ExcalidrawInitialDataState["files"],
  } as unknown as ExcalidrawInitialDataState;
}

import {
  type ElementConnection,
  type ImageArtifact,
  type VideoArtifact,
  filterCanvasConnections,
  getCanvasConnections,
  mediaConnectionData,
} from "@loomic/shared";
import { cachedAsset } from "./asset-cache";

import { getServerBaseUrl } from "./env";
import type {
  ExcalidrawApi,
  ExcalidrawElement,
  ExcalidrawFile,
} from "./excalidraw-types";
import { getAssetUrl } from "./server-api";

/** Video file extensions recognized for inline playback on canvas. */
const VIDEO_EXTENSIONS = [".mp4", ".webm", ".ogg", ".mov"];
const pendingImageInsertions = new Map<string, Promise<void>>();

/**
 * Check if a URL points to a video file based on extension or customData hint.
 * Used by canvas-editor (renderEmbeddable) and canvas-tool-menu (selection detection).
 */
export function isVideoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    // Strip query params/hash for extension check
    const pathname = new URL(url, "https://placeholder").pathname.toLowerCase();
    return VIDEO_EXTENSIONS.some((ext) => pathname.endsWith(ext));
  } catch {
    // Fallback: raw string check
    const lower = url.toLowerCase();
    return VIDEO_EXTENSIONS.some((ext) => lower.includes(ext));
  }
}

/**
 * Scale dimensions to fit within maxSize while preserving aspect ratio.
 */
export function scaleToFit(
  width: number,
  height: number,
  maxSize: number,
): { width: number; height: number } {
  if (width <= maxSize && height <= maxSize) {
    return { width, height };
  }
  const ratio = Math.min(maxSize / width, maxSize / height);
  return {
    width: Math.round(width * ratio),
    height: Math.round(height * ratio),
  };
}

/**
 * Compute the center of the current Excalidraw viewport.
 */
export function getViewportCenter(appState: {
  scrollX: number;
  scrollY: number;
  width: number;
  height: number;
  zoom: { value: number };
}): { x: number; y: number } {
  const zoom = appState.zoom?.value ?? 1;
  return {
    x: -appState.scrollX + appState.width / (2 * zoom),
    y: -appState.scrollY + appState.height / (2 * zoom),
  };
}

/**
 * Create an Excalidraw image element with all required fields.
 */
export function createExcalidrawImageElement(opts: {
  fileId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title?: string;
  source?: "generated" | "uploaded";
  assetId?: string;
  storageUrl?: string;
  jobId?: string;
}): ExcalidrawElement {
  const element: ExcalidrawElement = {
    type: "image",
    id: generateId(),
    x: opts.x,
    y: opts.y,
    width: opts.width,
    height: opts.height,
    angle: 0,
    fileId: opts.fileId,
    strokeColor: "#000000",
    backgroundColor: "transparent",
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    roughness: 0,
    opacity: 100,
    groupIds: [],
    roundness: null,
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
    status: "saved",
    scale: [1, 1],
    crop: null,
  };
  element.customData = {
    ...mediaConnectionData("image"),
    ...(opts.title ? { title: opts.title } : {}),
    ...(opts.source ? { source: opts.source } : {}),
    ...(opts.assetId ? { assetId: opts.assetId } : {}),
    ...(opts.storageUrl ? { storageUrl: opts.storageUrl } : {}),
    ...(opts.jobId ? { jobId: opts.jobId } : {}),
  };
  return element;
}

/**
 * Fetch an image URL and convert it to a data URL string.
 * Local assets are fetched directly; external images use the CORS proxy.
 */
export async function fetchAsDataURL(
  url: string,
  signal?: AbortSignal,
): Promise<string> {
  signal?.throwIfAborted();
  const value = await cachedAsset(
    url,
    (sharedSignal) => downloadAsDataURL(url, sharedSignal),
    signal,
  );
  signal?.throwIfAborted();
  return value;
}

async function downloadAsDataURL(
  url: string,
  signal?: AbortSignal,
): Promise<string> {
  const serverUrl = getServerBaseUrl();
  const parsed = new URL(url, serverUrl);
  const isLocalAsset =
    parsed.origin === new URL(serverUrl).origin &&
    (/^\/api\/uploads\/[^/]+\/file$/.test(parsed.pathname) ||
      parsed.pathname.startsWith("/api/local-files/"));
  const fetchUrl = isLocalAsset
    ? parsed.toString()
    : `${serverUrl}/api/proxy-image?url=${encodeURIComponent(url)}`;

  const response = await fetch(fetchUrl, ...(signal ? [{ signal }] : []));
  if (!response.ok) {
    let detail = "";
    try {
      const body = (await response.json()) as { error?: string };
      detail = body.error ? `: ${body.error}` : "";
    } catch {
      // Keep the HTTP status when the proxy returned a non-JSON response.
    }
    throw new Error(`Failed to fetch image (HTTP ${response.status})${detail}`);
  }
  const blob = await response.blob();
  signal?.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const abort = () => {
      reader.abort();
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    reader.onload = () => {
      cleanup();
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      cleanup();
      reject(new Error("Failed to convert image to data URL"));
    };
    reader.onabort = () => {
      cleanup();
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    reader.readAsDataURL(blob);
  });
}

/**
 * Insert an image artifact onto the Excalidraw canvas.
 */
export function insertImageOnCanvas(
  api: Pick<
    ExcalidrawApi,
    "addFiles" | "getSceneElements" | "getAppState" | "updateScene"
  >,
  artifact: ImageArtifact,
  accessToken?: string,
): Promise<void> {
  if (artifact.jobId) {
    if (
      api
        .getSceneElements()
        .some((element) => element.customData?.jobId === artifact.jobId)
    ) {
      return Promise.resolve();
    }
    const pending = pendingImageInsertions.get(artifact.jobId);
    if (pending) return pending;
  }

  const insertion = insertImageArtifact(api, artifact, accessToken);
  const jobId = artifact.jobId;
  if (!jobId) return insertion;

  pendingImageInsertions.set(jobId, insertion);
  return insertion.finally(() => {
    if (pendingImageInsertions.get(jobId) === insertion) {
      pendingImageInsertions.delete(jobId);
    }
  });
}

async function insertImageArtifact(
  api: Pick<
    ExcalidrawApi,
    "addFiles" | "getSceneElements" | "getAppState" | "updateScene"
  >,
  artifact: ImageArtifact,
  accessToken?: string,
): Promise<void> {
  let dataURL: string;
  try {
    dataURL = await fetchAsDataURL(artifact.url);
  } catch (initialError) {
    // Signed URLs expire. Refresh once through the authenticated asset endpoint
    // before reporting a canvas insertion failure.
    if (!artifact.assetId || !accessToken) throw initialError;
    const refreshed = await getAssetUrl(accessToken, artifact.assetId);
    dataURL = await fetchAsDataURL(refreshed.url);
  }
  const fileId = generateId();

  api.addFiles([
    {
      id: fileId,
      dataURL,
      mimeType: artifact.mimeType,
      created: Date.now(),
    },
  ]);

  // Smart auto-placement: viewport center if empty, next to elements if not.
  const scaled = scaleToFit(artifact.width, artifact.height, 600);
  const width = scaled.width;
  const height = scaled.height;
  const elements = api.getSceneElements().filter((el) => !el.isDeleted);
  let x: number;
  let y: number;

  if (elements.length === 0) {
    const center = getViewportCenter(api.getAppState());
    x = center.x - width / 2;
    y = center.y - height / 2;
  } else {
    const GAP = 40;
    let maxRight = Number.NEGATIVE_INFINITY;
    let rightEdgeY = 0;

    for (const el of elements) {
      const elRight = (el.x ?? 0) + (el.width ?? 0);
      if (elRight > maxRight) {
        maxRight = elRight;
        rightEdgeY = (el.y ?? 0) + (el.height ?? 0) / 2;
      }
    }

    x = maxRight + GAP;
    y = rightEdgeY - height / 2;
  }

  const element = createExcalidrawImageElement({
    fileId,
    x,
    y,
    width,
    height,
    ...(artifact.title ? { title: artifact.title } : {}),
    source: "generated",
    ...(artifact.assetId ? { assetId: artifact.assetId } : {}),
    storageUrl: artifact.url,
    ...(artifact.jobId ? { jobId: artifact.jobId } : {}),
  });

  api.updateScene({
    elements: [...api.getSceneElements(), element],
    captureUpdate: "IMMEDIATELY",
  });
}

/**
 * Insert a video artifact onto the Excalidraw canvas as an embeddable element.
 * Uses Excalidraw's native embeddable type with renderEmbeddable callback for inline playback.
 * No poster frame extraction needed -- the video plays directly on canvas.
 */
export async function insertVideoOnCanvas(
  api: Pick<ExcalidrawApi, "getSceneElements" | "getAppState" | "updateScene">,
  artifact: VideoArtifact,
): Promise<void> {
  // Dynamic import — excalidraw is client-only and cannot be imported at module level
  const { convertToExcalidrawElements } = await import(
    "@excalidraw/excalidraw"
  );

  // Use 800px max for video elements (larger than images since video benefits from more screen area).
  const scaled = scaleToFit(artifact.width, artifact.height, 800);
  const width = scaled.width;
  const height = scaled.height;
  const elements = api.getSceneElements().filter((el) => !el.isDeleted);
  let x: number;
  let y: number;

  if (elements.length === 0) {
    const center = getViewportCenter(api.getAppState());
    x = center.x - width / 2;
    y = center.y - height / 2;
  } else {
    const GAP = 40;
    let maxRight = Number.NEGATIVE_INFINITY;
    let rightEdgeY = 0;
    for (const el of elements) {
      const elRight = (el.x ?? 0) + (el.width ?? 0);
      if (elRight > maxRight) {
        maxRight = elRight;
        rightEdgeY = (el.y ?? 0) + (el.height ?? 0) / 2;
      }
    }
    x = maxRight + GAP;
    y = rightEdgeY - height / 2;
  }

  const newElements = convertToExcalidrawElements([
    {
      type: "embeddable",
      link: artifact.url,
      x,
      y,
      width,
      height,
      customData: {
        ...mediaConnectionData("video"),
        isVideo: true,
        mimeType: artifact.mimeType,
        durationSeconds: artifact.durationSeconds,
        title: artifact.title?.slice(0, 60),
        prompt: artifact.title,
      },
    },
  ] as never);

  const existing = api.getSceneElements();
  api.updateScene({
    elements: [...existing, ...(newElements as unknown as ExcalidrawElement[])],
    captureUpdate: "IMMEDIATELY",
  });
}

function generateId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

/** Resolve live upstream images when generation starts, rather than copying stale URLs into the target. */
export function getConnectedImageInputs(
  api: Pick<ExcalidrawApi, "getSceneElements" | "getFiles">,
  elementId: string,
  canvasConnections?: readonly ElementConnection[],
): string[] {
  return [
    ...new Set(
      getConnectedImageInputsWithIds(api, elementId, canvasConnections).map(
        (input) => input.url,
      ),
    ),
  ];
}

export function getConnectedImageInputsWithIds(
  api: Pick<ExcalidrawApi, "getSceneElements" | "getFiles">,
  elementId: string,
  canvasConnections?: readonly ElementConnection[],
): Array<{ url: string; connectionId: string }> {
  const elements = api.getSceneElements();
  const byId = new Map(elements.map((element) => [element.id, element]));
  const files = api.getFiles();
  const connections = canvasConnections
    ? filterCanvasConnections(elements, canvasConnections)
    : getCanvasConnections(elements);
  return connections
    .filter(
      (connection) =>
        connection.toElementId === elementId && connection.dataType === "image",
    )
    .map((connection) => {
      const source = byId.get(connection.fromElementId);
      const file = source?.fileId ? files[source.fileId] : undefined;
      const url =
        file?.dataURL && !file.dataURL.startsWith("oss://")
          ? file.dataURL
          : source?.customData?.storageUrl;
      if (typeof url !== "string" || !url)
        throw new Error(
          "连接的上游组件尚无可用图片，请先完成上游生成或等待图片加载。",
        );
      return { url, connectionId: connection.id };
    });
}

/** Preserve identity and connections when a generator becomes its generated media. */
export function replaceGeneratorWithMedia(
  api: Pick<ExcalidrawApi, "getSceneElements" | "updateScene">,
  elementId: string,
  media: ExcalidrawElement,
): void {
  let found = false;
  const elements = api.getSceneElements().map((element) => {
    if (element.id !== elementId || element.isDeleted) return element;
    found = true;
    return {
      ...media,
      id: elementId,
      x: element.x,
      y: element.y,
      width: element.width,
      height: element.height,
      angle: element.angle ?? 0,
      locked: element.locked ?? false,
      boundElements: element.boundElements ?? null,
      groupIds: element.groupIds ?? [],
      frameId: element.frameId ?? null,
      version: (typeof element.version === "number" ? element.version : 0) + 1,
      customData: {
        ...media.customData,
        connections: element.customData?.connections ?? [],
      },
    };
  });
  if (found) api.updateScene({ elements, captureUpdate: "IMMEDIATELY" });
}

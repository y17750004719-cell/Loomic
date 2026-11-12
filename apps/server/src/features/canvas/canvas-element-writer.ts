// apps/server/src/features/canvas/canvas-element-writer.ts

import {
  type CanvasContent,
  type Json,
  mediaConnectionData,
} from "@loomic/shared";
import type { LocalClient } from "../../database/user.js";
import { structuredLogger } from "../../utils/structured-logger.js";
import { parseCanvasContent } from "./type-guards.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type CanvasElement = Record<string, unknown>;

type ImageInsertOpts = {
  canvasId: string;
  objectPath: string; // Storage path for oss:// marker (already uploaded by worker)
  assetId?: string;
  jobId?: string;
  width: number;
  height: number;
  mimeType: string;
  title?: string;
};

type VideoInsertOpts = {
  jobId?: string;
  assetId?: string;
  canvasId: string;
  signedUrl: string; // Public URL for embeddable link
  width: number;
  height: number;
  mimeType: string;
  durationSeconds?: number;
  title?: string;
  prompt?: string;
};

type Placement = { x: number; y: number; width: number; height: number };

type InsertResult = { elementId: string };

// ---------------------------------------------------------------------------
// Placement calculation (ported from apps/web/src/lib/canvas-elements.ts)
// ---------------------------------------------------------------------------

function scaleToFit(
  width: number,
  height: number,
  maxSize: number,
): { width: number; height: number } {
  if (width <= maxSize && height <= maxSize) return { width, height };
  const ratio = Math.min(maxSize / width, maxSize / height);
  return {
    width: Math.round(width * ratio),
    height: Math.round(height * ratio),
  };
}

function calculateAutoPlacement(
  elements: CanvasElement[],
  assetWidth: number,
  assetHeight: number,
  maxSize: number,
): Placement {
  const scaled = scaleToFit(assetWidth, assetHeight, maxSize);
  const visible = elements.filter((el) => !el.isDeleted);

  if (visible.length === 0) {
    // Empty canvas: center around origin
    return {
      x: -scaled.width / 2,
      y: -scaled.height / 2,
      width: scaled.width,
      height: scaled.height,
    };
  }

  // Place right of the rightmost element with 40px gap
  const GAP = 40;
  let maxRight = Number.NEGATIVE_INFINITY;
  let rightEdgeY = 0;
  for (const el of visible) {
    const elRight = (Number(el.x) || 0) + (Number(el.width) || 0);
    if (elRight > maxRight) {
      maxRight = elRight;
      rightEdgeY = (Number(el.y) || 0) + (Number(el.height) || 0) / 2;
    }
  }
  return {
    x: maxRight + GAP,
    y: rightEdgeY - scaled.height / 2,
    width: scaled.width,
    height: scaled.height,
  };
}

// ---------------------------------------------------------------------------
// Element builders
// ---------------------------------------------------------------------------

function generateId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

function buildImageElement(
  fileId: string,
  placement: Placement,
  opts: ImageInsertOpts,
): CanvasElement {
  return {
    type: "image",
    id: generateId(),
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    angle: 0,
    fileId,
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
    customData: {
      ...mediaConnectionData("image"),
      ...(opts.title ? { title: opts.title } : {}),
      ...(opts.assetId ? { assetId: opts.assetId } : {}),
      ...(opts.jobId ? { jobId: opts.jobId } : {}),
      source: "generated" as const,
    },
  };
}

function buildVideoElement(
  placement: Placement,
  opts: VideoInsertOpts,
): CanvasElement {
  return {
    type: "embeddable",
    id: generateId(),
    x: placement.x,
    y: placement.y,
    width: placement.width,
    height: placement.height,
    angle: 0,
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
    link: opts.signedUrl,
    locked: false,
    customData: {
      ...mediaConnectionData("video"),
      ...(opts.jobId ? { jobId: opts.jobId } : {}),
      ...(opts.assetId ? { assetId: opts.assetId } : {}),
      isVideo: true,
      mimeType: opts.mimeType,
      ...(opts.durationSeconds != null
        ? { durationSeconds: opts.durationSeconds }
        : {}),
      ...(opts.title ? { title: opts.title } : {}),
      ...(opts.prompt ? { prompt: opts.prompt } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Public API — Read-Modify-Write canvas content
// ---------------------------------------------------------------------------

const CANVAS_FILES_BUCKET = "project-assets";
const IMAGE_MAX_SIZE = 600;
const VIDEO_MAX_SIZE = 800;

async function appendCanvasElement(
  client: LocalClient,
  canvasId: string,
  build: (content: CanvasContent) => {
    element: CanvasElement;
    files?: CanvasContent["files"];
  },
  findExisting?: (content: CanvasContent) => CanvasElement | undefined,
): Promise<InsertResult> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { data, error } = await client
      .from("canvases")
      .select("content, version, canvas_type")
      .eq("id", canvasId)
      .single();
    if (error || !data) throw new Error(`Canvas not found: ${canvasId}`);
    if ((data.canvas_type ?? "excalidraw") !== "excalidraw") {
      throw new Error(
        "Excalidraw elements cannot be written to a workflow canvas.",
      );
    }
    const originalContent =
      data.content &&
      typeof data.content === "object" &&
      !Array.isArray(data.content)
        ? (data.content as Record<string, unknown>)
        : {};
    const content = parseCanvasContent(data.content ?? {});
    const existing = findExisting?.(content);
    if (existing) return { elementId: existing.id as string };
    const { element, files } = build(content);
    const { data: updated, error: writeError } = await client
      .from("canvases")
      .update({
        content: {
          ...originalContent,
          ...content,
          elements: [...content.elements, element],
          ...(files ? { files } : {}),
        } as unknown as Json,
        version: data.version + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", canvasId)
      .eq("version", data.version)
      .select("id")
      .maybeSingle();
    if (writeError)
      throw new Error(`Failed to write canvas: ${writeError.message}`);
    if (updated) return { elementId: element.id as string };
    // Jitter lets contending workers make progress without synchronizing retries.
    await new Promise((resolve) => setTimeout(resolve, 1 + Math.random() * 10));
  }
  throw new Error("Canvas update conflict - too many retries");
}

/**
 * Insert an image element into a canvas. Reads current content, appends element
 * with automatic placement, writes it back.
 *
 * The image file is already in local storage (uploaded by worker executor).
 * Keep its storage reference; canvas loading resolves it for Excalidraw.
 */
export async function insertImageElement(
  client: LocalClient,
  opts: ImageInsertOpts,
): Promise<InsertResult> {
  const dataURL = `oss://${CANVAS_FILES_BUCKET}/${opts.objectPath}`;
  const fileId = generateId();
  const result = await appendCanvasElement(
    client,
    opts.canvasId,
    (content) => ({
      element: buildImageElement(
        fileId,
        calculateAutoPlacement(
          content.elements,
          opts.width,
          opts.height,
          IMAGE_MAX_SIZE,
        ),
        opts,
      ),
      files: {
        ...content.files,
        [fileId]: {
          id: fileId,
          dataURL,
          mimeType: opts.mimeType,
          created: Date.now(),
        },
      },
    }),
    opts.jobId
      ? (content) =>
          content.elements.find(
            (element) =>
              element.type === "image" &&
              (element.customData as Record<string, unknown> | undefined)
                ?.jobId === opts.jobId,
          )
      : undefined,
  );

  structuredLogger.info("canvas_image_element_inserted", {
    canvasId: opts.canvasId,
    elementId: result.elementId,
  });
  return result;
}

/**
 * Insert a video element into a canvas. Videos use Excalidraw's `embeddable`
 * type with a link URL — no files map entry needed.
 */
export async function insertVideoElement(
  client: LocalClient,
  opts: VideoInsertOpts,
): Promise<InsertResult> {
  const result = await appendCanvasElement(
    client,
    opts.canvasId,
    (content) => ({
      element: buildVideoElement(
        calculateAutoPlacement(
          content.elements,
          opts.width,
          opts.height,
          VIDEO_MAX_SIZE,
        ),
        opts,
      ),
    }),
    opts.jobId
      ? (content) =>
          content.elements.find(
            (element) =>
              element.type === "embeddable" &&
              (element.customData as Record<string, unknown> | undefined)
                ?.jobId === opts.jobId,
          )
      : undefined,
  );

  structuredLogger.info("canvas_video_element_inserted", {
    canvasId: opts.canvasId,
    elementId: result.elementId,
  });
  return result;
}

// apps/server/src/features/canvas/canvas-element-writer.ts

import {
  type CanvasContent,
  type Json,
  mediaConnectionData,
} from "@loomic/shared";
import type { UserSupabaseClient } from "../../supabase/user.js";
import { structuredLogger } from "../../utils/structured-logger.js";
import { parseCanvasContent } from "./type-guards.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type CanvasElement = Record<string, unknown>;

type ImageInsertOpts = {
  canvasId: string;
  objectPath: string; // Storage path for oss:// marker (already uploaded by worker)
  sourceUrl?: string;
  width: number;
  height: number;
  mimeType: string;
  title?: string;
};

type VideoInsertOpts = {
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
  client: UserSupabaseClient,
  canvasId: string,
  build: (content: CanvasContent) => {
    element: CanvasElement;
    files?: CanvasContent["files"];
  },
): Promise<InsertResult> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { data, error } = await client
      .from("canvases")
      .select("content, version")
      .eq("id", canvasId)
      .single();
    if (error || !data) throw new Error(`Canvas not found: ${canvasId}`);
    const originalContent =
      data.content &&
      typeof data.content === "object" &&
      !Array.isArray(data.content)
        ? (data.content as Record<string, unknown>)
        : {};
    const content = parseCanvasContent(data.content ?? {});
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
 * The image file is already in Supabase Storage (uploaded by worker executor).
 * We download it and embed as base64 dataURL in the canvas files map so
 * Excalidraw can render it natively (consistent with frontend-inserted images).
 */
export async function insertImageElement(
  client: UserSupabaseClient,
  opts: ImageInsertOpts,
): Promise<InsertResult> {
  // 1. Download image from storage and convert to base64 dataURL
  let buffer: Buffer;
  if (opts.sourceUrl) {
    const response = await fetch(opts.sourceUrl);
    if (!response.ok) {
      throw new Error(`Failed to download image: ${response.status}`);
    }
    buffer = Buffer.from(await response.arrayBuffer());
  } else {
    const { data: blob, error: dlError } = await client.storage
      .from(CANVAS_FILES_BUCKET)
      .download(opts.objectPath);
    if (dlError || !blob) {
      throw new Error(
        `Failed to download image from storage: ${dlError?.message ?? "no data"}`,
      );
    }
    buffer = Buffer.from(await blob.arrayBuffer());
  }
  const base64 = buffer.toString("base64");
  const dataURL = `data:${opts.mimeType};base64,${base64}`;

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
  client: UserSupabaseClient,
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
  );

  structuredLogger.info("canvas_video_element_inserted", {
    canvasId: opts.canvasId,
    elementId: result.elementId,
  });
  return result;
}

"use client";

import "@excalidraw/excalidraw/index.css";

import { useTheme } from "next-themes";
import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { fetchAsDataURL, isVideoUrl } from "../lib/canvas-elements";
import { normalizeCanvasElements } from "../lib/canvas-normalize";
import { getServerBaseUrl } from "../lib/env";
import { toExcalidrawInitialData } from "../lib/excalidraw-types";
import type {
  ExcalidrawApi,
  ExcalidrawAppState,
  ExcalidrawElement,
  ExcalidrawFile,
} from "../lib/excalidraw-types";
import {
  ApiApplicationError,
  saveCanvas,
  uploadFile,
  uploadThumbnail,
} from "../lib/server-api";
import { getCanvasImageItems } from "./canvas-image-picker";
import { CanvasToolMenu } from "./canvas-tool-menu";
import { VideoCanvasElement } from "./canvas/video-canvas-element";
import { ErrorBoundary } from "./error-boundary";

const Excalidraw = dynamic(
  () => import("@excalidraw/excalidraw").then((mod) => mod.Excalidraw),
  { ssr: false },
);

// Safari <16.4 does not support requestIdleCallback — provide a fallback
// that defers via setTimeout(cb, 1) to approximate idle scheduling.
const ric: typeof requestIdleCallback =
  typeof window !== "undefined" && window.requestIdleCallback
    ? window.requestIdleCallback.bind(window)
    : (cb: IdleRequestCallback) => setTimeout(cb, 1) as unknown as number;
const cic: typeof cancelIdleCallback =
  typeof window !== "undefined" && window.cancelIdleCallback
    ? window.cancelIdleCallback.bind(window)
    : clearTimeout;

// Memoize CanvasToolMenu to prevent re-renders when parent state changes
// (e.g. selection changes in the editor don't need to re-render the toolbar)
const MemoizedCanvasToolMenu = memo(CanvasToolMenu);

export type CanvasSelectedElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  fileId?: string;
  dataUrl?: string;
  name?: string;
  mimeType?: string;
  /** Supabase storage public URL -- prefer over dataUrl for message attachments */
  storageUrl?: string;
};

type CanvasEditorProps = {
  canvasId: string;
  projectId: string;
  accessToken: string;
  initialContent: {
    elements: Record<string, unknown>[];
    appState: Record<string, unknown>;
    files: Record<string, Record<string, unknown>>;
  };
  onApiReady?: (api: ExcalidrawApi) => void;
  leftPanelOpen?: boolean;
  chatOpen?: boolean;
  sidebarWidth?: number;
  onSelectionChange?: (elements: CanvasSelectedElement[]) => void;
};

const SAVE_DEBOUNCE_MS = 1500;
const THUMBNAIL_DEBOUNCE_MS = 10_000;
const THUMBNAIL_MAX_SIZE = 400;

function logCanvasSaveError(canvasId: string, error: unknown) {
  console.error(
    "[canvas-editor] save failed:",
    {
      canvasId,
      code: error instanceof ApiApplicationError ? error.code : undefined,
    },
    error,
  );
}

async function serializeCanvasFiles(
  rawFiles: Record<string, ExcalidrawFile>,
  initialFiles: Record<string, Record<string, unknown>>,
  accessToken: string,
  projectId: string,
  uploadingFilesRef?: React.MutableRefObject<Set<string>>,
) {
  const files: Record<string, Record<string, unknown>> = {};

  for (const [id, file] of Object.entries(rawFiles)) {
    const storedDataURL = initialFiles[id]?.dataURL;

    // Already uploaded (has oss:// reference)
    if (typeof storedDataURL === "string" && storedDataURL.startsWith("oss://")) {
      files[id] = {
        id: file.id,
        dataURL: storedDataURL,
        mimeType: file.mimeType,
        created: file.created,
      };
      continue;
    }

    // New file - upload it first
    if (file.dataURL && file.dataURL.startsWith("data:")) {
      try {
        // Mark file as uploading
        if (uploadingFilesRef) {
          uploadingFilesRef.current.add(id);
        }

        const sizeKB = Math.round(file.dataURL.length / 1024);
        console.log(`[canvas-editor] uploading new file ${id} (${sizeKB} KB)`);

        // Convert dataURL to Blob
        const response = await fetch(file.dataURL);
        const blob = await response.blob();
        const fileToUpload = new File([blob], `canvas-image-${id}`, {
          type: file.mimeType || "image/png",
        });

        // Upload to server
        const uploadResult = await uploadFile(accessToken, fileToUpload, projectId);

        // Mark upload complete
        if (uploadingFilesRef) {
          uploadingFilesRef.current.delete(id);
        }

        // Store with oss:// reference
        files[id] = {
          id: file.id,
          dataURL: `oss://${uploadResult.asset.id}`,
          mimeType: file.mimeType,
          created: file.created,
        };
        console.log(`[canvas-editor] uploaded file ${id} → ${uploadResult.asset.id}`);
      } catch (error) {
        // Mark upload failed
        if (uploadingFilesRef) {
          uploadingFilesRef.current.delete(id);
        }
        console.error(`[canvas-editor] failed to upload file ${id}:`, error);
        // Skip this file on error
      }
    }
  }

  return files;
}

export function CanvasEditor({
  canvasId,
  projectId,
  accessToken,
  initialContent,
  onApiReady,
  leftPanelOpen,
  chatOpen,
  sidebarWidth,
  onSelectionChange,
}: CanvasEditorProps) {
  const { resolvedTheme } = useTheme();
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbnailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accessTokenRef = useRef(accessToken);
  accessTokenRef.current = accessToken;
  const canvasIdRef = useRef(canvasId);
  canvasIdRef.current = canvasId;
  const [excalidrawApi, setExcalidrawApi] = useState<ExcalidrawApi | null>(
    null,
  );
  const prevSelectionRef = useRef<CanvasSelectedElement[]>([]);
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  // Tracks whether the one-time normalization pass has already run
  const normalizedRef = useRef(false);

  // Guard: prevent auto-save until Excalidraw has fully hydrated with initial data.
  // Without this, a page reload can fire onChange with empty elements before
  // initialData is applied, causing a FULL REPLACE that wipes existing content.
  const hydratedRef = useRef(false);
  const storageFilesReadyRef = useRef(false);
  const initialElementCountRef = useRef(
    initialContent.elements.filter((e) => !e.isDeleted).length,
  );

  // Track pending save payload so we can flush on tab close / unmount
  const pendingSaveRef = useRef<{
    elements: Record<string, unknown>[];
    appState: Record<string, unknown>;
    files: Record<string, Record<string, unknown>>;
  } | null>(null);

  // Ref to hold initialContent.files for storageUrl lookup in handleChange
  // without adding the full initialContent to the dependency array.
  const initialFilesRef = useRef(initialContent.files);
  initialFilesRef.current = initialContent.files;

  // Track files currently being uploaded to prevent data loss on tab close
  const uploadingFilesRef = useRef<Set<string>>(new Set());

  // Separate inline files (ready) from storage URLs (need async fetch)
  const { inlineFiles, pendingUrls } = useMemo(() => {
    const inline: Record<string, Record<string, unknown>> = {};
    const pending: Array<{
      fileId: string;
      url: string;
      meta: Record<string, unknown>;
    }> = [];
    for (const [fileId, fileData] of Object.entries(initialContent.files)) {
      if (typeof fileData.storageUrl === "string" && fileData.storageUrl) {
        pending.push({ fileId, url: fileData.storageUrl, meta: fileData });
      } else if (
        typeof fileData.dataURL === "string" &&
        fileData.dataURL.length > 0 &&
        !fileData.dataURL.startsWith("oss://")
      ) {
        inline[fileId] = fileData;
      }
    }
    storageFilesReadyRef.current = pending.length === 0;
    return { inlineFiles: inline, pendingUrls: pending };
  }, [initialContent.files]);

  // Lazily resolve storage URLs and inject into Excalidraw
  useEffect(() => {
    if (!excalidrawApi || pendingUrls.length === 0) return;
    const api = excalidrawApi;
    let cancelled = false;

    async function resolveFiles() {
      const resolved: Record<string, ExcalidrawFile> = {};
      await Promise.all(
        pendingUrls.map(async ({ fileId, url, meta }) => {
          try {
            const dataURL = await fetchAsDataURL(url);
            const mimeType = dataURL.match(/^data:([^;,]+)/)?.[1];
            resolved[fileId] = {
              id: typeof meta.id === "string" ? meta.id : fileId,
              mimeType:
                typeof meta.mimeType === "string"
                  ? meta.mimeType
                  : (mimeType ?? "image/png"),
              created:
                typeof meta.created === "number" ? meta.created : Date.now(),
              dataURL,
            };
          } catch (err) {
            console.warn(
              `[canvas-editor] Failed to resolve file ${fileId}:`,
              err,
            );
          }
        }),
      );
      if (!cancelled && Object.keys(resolved).length > 0) {
        api.addFiles(Object.values(resolved));
        console.log(
          `[canvas-editor] Resolved ${Object.keys(resolved).length} storage files`,
        );
      }
      if (!cancelled && Object.keys(resolved).length === pendingUrls.length) {
        storageFilesReadyRef.current = true;
      }
    }

    resolveFiles();
    return () => {
      cancelled = true;
    };
  }, [excalidrawApi, pendingUrls]);

  const handleExcalidrawApi = useCallback(
    (api: ExcalidrawApi) => {
      setExcalidrawApi(api);
      onApiReady?.(api);
    },
    [onApiReady],
  );

  // Normalize agent-created elements on initial load.
  // Uses DOM text measurement to fix server-side approximation errors.
  useEffect(() => {
    if (!excalidrawApi || normalizedRef.current) return;
    normalizedRef.current = true;

    // Run normalization after Excalidraw has loaded fonts.
    // Store the handle so we can cancel on unmount to prevent memory leaks.
    const idleHandle = ric(async () => {
      try {
        const sceneElements = excalidrawApi.getSceneElements();
        // Create mutable copies for normalization
        const mutableElements = sceneElements.map((el) => ({ ...el }));
        const { changed } = normalizeCanvasElements(mutableElements);

        if (changed) {
          console.log("[canvas-editor] normalized agent-created elements");
          excalidrawApi.updateScene({
            elements: mutableElements,
            captureUpdate: "NONE",
          });
          // Persist normalized elements to DB
          const files = await serializeCanvasFiles(
            excalidrawApi.getFiles(),
            initialFilesRef.current,
            accessTokenRef.current,
            projectId,
            uploadingFilesRef,
          );
          const appState = excalidrawApi.getAppState();
          saveCanvas(accessTokenRef.current, canvasIdRef.current, {
            elements: mutableElements.filter((el) => !el.isDeleted),
            appState: {
              viewBackgroundColor: appState.viewBackgroundColor,
              gridModeEnabled: appState.gridModeEnabled,
            },
            files,
          }).catch((error) => logCanvasSaveError(canvasIdRef.current, error));
        }
      } catch (err) {
        console.warn("[canvas-editor] normalization failed:", err);
      }

      // Mark hydrated after normalization — auto-save is now safe.
      // Before this point, onChange may fire with incomplete element lists
      // during Excalidraw's internal initialization, which would cause a
      // FULL REPLACE with empty content and silently wipe existing data.
      hydratedRef.current = true;
    });
    return () => cic(idleHandle);
  }, [excalidrawApi]);

  const handleChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: ExcalidrawAppState) => {
      // Skip auto-save until Excalidraw has fully hydrated with initial data.
      // During initialization, onChange may fire with empty/partial elements
      // which would wipe the persisted canvas via FULL REPLACE.
      if (!hydratedRef.current) return;
      if (!storageFilesReadyRef.current) return;

      // --- 1. Debounced save ---
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      // Mark that a save is pending. The full payload is built lazily inside
      // the timeout to avoid constructing the files map on every drag frame.
      pendingSaveRef.current = { elements: [], appState: {}, files: {} };

      saveTimerRef.current = setTimeout(async () => {
        // Build the full payload only when the debounce fires
        const files = excalidrawApi
          ? await serializeCanvasFiles(
              excalidrawApi.getFiles(),
              initialFilesRef.current,
              accessTokenRef.current,
              projectId,
              uploadingFilesRef,
            )
          : {};
        const content = {
          elements: elements.filter((el) => !el.isDeleted) as Record<
            string,
            unknown
          >[],
          appState: {
            viewBackgroundColor: appState.viewBackgroundColor,
            gridModeEnabled: appState.gridModeEnabled,
          },
          files,
        };
        pendingSaveRef.current = content;

        saveCanvas(accessTokenRef.current, canvasId, content)
          .then(() => {
            if (pendingSaveRef.current === content) {
              pendingSaveRef.current = null;
            }
          })
          .catch((error) => logCanvasSaveError(canvasId, error));
      }, SAVE_DEBOUNCE_MS);

      // --- 2. Debounced thumbnail (runs much less frequently than save) ---
      if (thumbnailTimerRef.current) clearTimeout(thumbnailTimerRef.current);
      thumbnailTimerRef.current = setTimeout(async () => {
        if (!excalidrawApi) return;
        try {
          const { exportToBlob } = await import("@excalidraw/excalidraw");
          const sceneElements = excalidrawApi.getSceneElements();
          const sceneFiles = excalidrawApi.getFiles();
          if (!sceneElements.length) return;

          const blob = await exportToBlob({
            elements: sceneElements,
            appState: { exportBackground: true },
            files: sceneFiles,
            mimeType: "image/webp",
            quality: 0.8,
            maxWidthOrHeight: THUMBNAIL_MAX_SIZE,
          });

          console.log(
            "[canvas-editor] uploading thumbnail, blob size:",
            blob.size,
          );
          await uploadThumbnail(accessTokenRef.current, projectId, blob);
          console.log("[canvas-editor] thumbnail uploaded OK");
        } catch (err) {
          console.warn(
            "[canvas-editor] thumbnail generation/upload failed:",
            err,
          );
        }
      }, THUMBNAIL_DEBOUNCE_MS);

      // --- 3. Selection change detection ---
      if (onSelectionChangeRef.current) {
        const selectedIds = appState.selectedElementIds as
          | Record<string, boolean>
          | undefined;
        const selFiles: Record<string, ExcalidrawFile> =
          excalidrawApi?.getFiles() ?? {};
        const imageItems = new Map(
          getCanvasImageItems(elements, selFiles, initialFilesRef.current).map(
            (item) => [item.assetId, item],
          ),
        );
        const selected: CanvasSelectedElement[] = elements
          .filter((el) => selectedIds?.[el.id] && !el.isDeleted)
          .map((el) => {
            const base: CanvasSelectedElement = {
              id: el.id,
              type: el.type,
              x: el.x ?? 0,
              y: el.y ?? 0,
              width: el.width ?? 0,
              height: el.height ?? 0,
            };
            if (el.type === "text" && el.text) {
              base.text = el.text;
            }
            if (el.type === "image" && el.fileId) {
              base.fileId = el.fileId;
              const item = imageItems.get(el.id);
              if (item) {
                base.name = item.name;
                base.mimeType = item.mimeType;
              }
              const file = selFiles[el.fileId];
              if (file?.dataURL) {
                base.dataUrl = file.dataURL;
              }
              // Prefer storage URL over base64 dataUrl for message attachments.
              // Sources: 1) element customData (model-generated images)
              //          2) initial canvas content files (server-resolved URLs)
              const sUrl =
                el.customData?.storageUrl ??
                initialFilesRef.current[el.fileId]?.storageUrl;
              if (typeof sUrl === "string" && sUrl) {
                base.storageUrl = sUrl;
              }
            }
            return base;
          });
        // File recovery must propagate even when the selected IDs stay the same.
        const previous = prevSelectionRef.current;
        if (
          selected.length !== previous.length ||
          selected.some((element, index) => {
            const prev = previous[index];
            return (
              !prev ||
              element.id !== prev.id ||
              element.type !== prev.type ||
              element.fileId !== prev.fileId ||
              element.dataUrl !== prev.dataUrl ||
              element.storageUrl !== prev.storageUrl ||
              element.name !== prev.name ||
              element.mimeType !== prev.mimeType ||
              element.text !== prev.text
            );
          })
        ) {
          prevSelectionRef.current = selected;
          onSelectionChangeRef.current(selected);
        }
      }
    },
    [canvasId, projectId, excalidrawApi],
  );

  // Flush pending save on page close (beforeunload) and component unmount
  useEffect(() => {
    const flushBeforeUnload = (event: BeforeUnloadEvent) => {
      // Warn user if uploads are in progress
      if (uploadingFilesRef.current.size > 0) {
        const msg = "Files are still uploading. Closing now will lose unsaved work.";
        event.preventDefault();
        event.returnValue = msg;
        return msg;
      }

      if (!pendingSaveRef.current) return;

      // Build the real payload synchronously (skip uploading new images)
      if (!excalidrawApi) return;
      if (!hydratedRef.current) return;
      if (!storageFilesReadyRef.current) return;

      try {
        const sceneElements = excalidrawApi.getSceneElements();
        const rawFiles = excalidrawApi.getFiles();
        const appState = excalidrawApi.getAppState();

        const liveCount = sceneElements.filter((el) => !el.isDeleted).length;
        if (liveCount === 0 && initialElementCountRef.current > 0) {
          return;
        }

        // Synchronous serialization: only save already-uploaded files
        const files: Record<string, ExcalidrawFile> = {};
        for (const [fileId, file] of Object.entries(rawFiles)) {
          const initial = initialFilesRef.current[fileId];
          const storageUrl = initial?.storageUrl;
          if (typeof storageUrl === "string" && storageUrl.startsWith("oss://")) {
            files[fileId] = {
              id: fileId,
              dataURL: storageUrl,
              mimeType: file.mimeType,
              created: file.created,
            };
          }
        }

        const payload = {
          elements: sceneElements.filter((el) => !el.isDeleted),
          appState: {
            viewBackgroundColor: appState.viewBackgroundColor,
            gridModeEnabled: appState.gridModeEnabled,
          },
          files,
        };

        // Use fetch with keepalive to ensure the request survives page teardown.
        const url = `${getServerBaseUrl()}/api/canvases/${canvasIdRef.current}`;
        fetch(url, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${accessTokenRef.current}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ content: payload }),
          keepalive: true,
        });
      } catch {
        // Best-effort -- nothing we can do if it fails during page teardown
      }
      pendingSaveRef.current = null;
    };

    window.addEventListener("beforeunload", flushBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", flushBeforeUnload);

      // Cancel pending debounce timers
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (thumbnailTimerRef.current) clearTimeout(thumbnailTimerRef.current);

      // Flush pending save on component unmount (e.g. SPA navigation)
      if (pendingSaveRef.current && excalidrawApi) {
        // Synchronous version: only save already-uploaded files
        try {
          const sceneElements = excalidrawApi.getSceneElements();
          const rawFiles = excalidrawApi.getFiles();
          const appState = excalidrawApi.getAppState();

          const files: Record<string, ExcalidrawFile> = {};
          for (const [fileId, file] of Object.entries(rawFiles)) {
            const initial = initialFilesRef.current[fileId];
            const storageUrl = initial?.storageUrl;
            if (typeof storageUrl === "string" && storageUrl.startsWith("oss://")) {
              files[fileId] = {
                id: fileId,
                dataURL: storageUrl,
                mimeType: file.mimeType,
                created: file.created,
              };
            }
          }

          const payload = {
            elements: sceneElements.filter((el) => !el.isDeleted),
            appState: {
              viewBackgroundColor: appState.viewBackgroundColor,
              gridModeEnabled: appState.gridModeEnabled,
            },
            files,
          };

          saveCanvas(
            accessTokenRef.current,
            canvasIdRef.current,
            payload,
          ).catch((error) => logCanvasSaveError(canvasIdRef.current, error));
        } catch (err) {
          console.warn("[canvas-editor] unmount save failed:", err);
        }
        pendingSaveRef.current = null;
      }
    };
  }, []);

  // Render custom embeddable content for video elements on canvas.
  // Excalidraw calls this for every embeddable element; we intercept video URLs
  // and render an inline player, falling back to default for everything else.
  const renderEmbeddable = useCallback(
    (element: ExcalidrawElement, _appState: unknown) => {
      const link = element?.link;
      if (typeof link === "string" && isVideoUrl(link)) {
        return (
          <VideoCanvasElement
            src={link}
            width={element.width ?? 640}
            height={element.height ?? 360}
          />
        );
      }
      // Return null to let Excalidraw handle non-video embeddables with default behavior
      return null;
    },
    [],
  );

  // Allow any URL as a valid embeddable so our video links are accepted
  const validateEmbeddable = useCallback(() => true, []);

  return (
    <ErrorBoundary
      onError={(err) => console.error("[canvas-editor] render crashed:", err)}
    >
      <div className="h-full w-full relative">
        <Excalidraw
          theme={resolvedTheme === "dark" ? "dark" : "light"}
          initialData={toExcalidrawInitialData({
            elements: initialContent.elements,
            appState: initialContent.appState,
            files: inlineFiles,
          })}
          onChange={handleChange}
          excalidrawAPI={(api) =>
            handleExcalidrawApi(api as unknown as ExcalidrawApi)
          }
          renderEmbeddable={renderEmbeddable}
          validateEmbeddable={validateEmbeddable}
        />
        {excalidrawApi && (
          <MemoizedCanvasToolMenu
            accessToken={accessToken}
            excalidrawApi={excalidrawApi}
            leftPanelOpen={leftPanelOpen ?? false}
            chatOpen={chatOpen ?? false}
            sidebarWidth={sidebarWidth ?? 400}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}

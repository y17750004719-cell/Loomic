import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getCanvasImageItems } from "../components/canvas-image-picker";
import { fetchAsDataURL } from "../lib/canvas-elements";
import { normalizeCanvasElements } from "../lib/canvas-normalize";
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

const SAVE_DEBOUNCE_MS = 1500;
const THUMBNAIL_DEBOUNCE_MS = 10_000;
const THUMBNAIL_MAX_SIZE = 400;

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
  storageUrl?: string;
};

type InitialContent = {
  elements: Record<string, unknown>[];
  appState: Record<string, unknown>;
  files: Record<string, Record<string, unknown>>;
};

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

function serializeCanvasFiles(
  rawFiles: Record<string, ExcalidrawFile>,
  initialFiles: Record<string, Record<string, unknown>>,
  accessToken: string,
  projectId: string,
  canvasId: string,
  uploadingFilesRef: React.MutableRefObject<Set<string>>,
) {
  const files: Record<string, Record<string, unknown>> = {};
  const uploads: Promise<void>[] = [];
  for (const [id, file] of Object.entries(rawFiles)) {
    const storedDataURL = initialFiles[id]?.dataURL;
    if (
      typeof storedDataURL === "string" &&
      storedDataURL.startsWith("oss://")
    ) {
      files[id] = {
        id: file.id,
        dataURL: storedDataURL,
        mimeType: file.mimeType,
        created: file.created,
      };
      continue;
    }
    if (!file.dataURL?.startsWith("data:")) continue;
    uploads.push(
      (async () => {
        uploadingFilesRef.current.add(id);
        try {
          const blob = await (await fetch(file.dataURL)).blob();
          const result = await uploadFile(
            accessToken,
            new File([blob], `canvas-image-${id}`, {
              type: file.mimeType || "image/png",
            }),
            projectId,
            canvasId,
          );
          files[id] = {
            id: file.id,
            dataURL: `oss://${result.asset.bucket}/${result.asset.objectPath}`,
            mimeType: file.mimeType,
            created: file.created,
          };
        } catch (error) {
          console.error(`[canvas-editor] failed to upload file ${id}:`, error);
        } finally {
          uploadingFilesRef.current.delete(id);
        }
      })(),
    );
  }
  return uploads.length > 0 ? Promise.all(uploads).then(() => files) : files;
}

export function useCanvasPersistence(options: {
  canvasId: string;
  projectId: string;
  accessToken: string;
  initialContent: InitialContent;
  onApiReady?: (api: ExcalidrawApi) => void;
  onSelectionChange?: (elements: CanvasSelectedElement[]) => void;
}) {
  const {
    canvasId,
    projectId,
    accessToken,
    initialContent,
    onApiReady,
    onSelectionChange,
  } = options;
  const [excalidrawApi, setExcalidrawApi] = useState<ExcalidrawApi | null>(
    null,
  );
  const accessTokenRef = useRef(accessToken);
  accessTokenRef.current = accessToken;
  const canvasIdRef = useRef(canvasId);
  canvasIdRef.current = canvasId;
  const initialFilesRef = useRef(initialContent.files);
  initialFilesRef.current = initialContent.files;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbnailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const normalizedRef = useRef(false);
  const hydratedRef = useRef(false);
  const uploadingFilesRef = useRef(new Set<string>());
  const storageFilesReadyRef = useRef(false);
  const initialElementCountRef = useRef(
    initialContent.elements.filter((e) => !e.isDeleted).length,
  );
  const prevSelectionRef = useRef<CanvasSelectedElement[]>([]);
  const pendingSaveRef = useRef<{
    elements: Record<string, unknown>[];
    appState: Record<string, unknown>;
    files: Record<string, Record<string, unknown>>;
  } | null>(null);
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

  useEffect(() => {
    if (!excalidrawApi || pendingUrls.length === 0) return;
    let cancelled = false;
    void Promise.all(
      pendingUrls.map(async ({ fileId, url, meta }) => {
        try {
          const dataURL = await fetchAsDataURL(url);
          return {
            id: typeof meta.id === "string" ? meta.id : fileId,
            mimeType:
              typeof meta.mimeType === "string"
                ? meta.mimeType
                : (dataURL.match(/^data:([^;,]+)/)?.[1] ?? "image/png"),
            created:
              typeof meta.created === "number" ? meta.created : Date.now(),
            dataURL,
          } satisfies ExcalidrawFile;
        } catch (error) {
          console.warn(
            `[canvas-editor] Failed to resolve file ${fileId}:`,
            error,
          );
          return null;
        }
      }),
    ).then((files) => {
      if (cancelled) return;
      const resolved = files.filter(
        (file): file is ExcalidrawFile => file !== null,
      );
      if (resolved.length > 0) excalidrawApi.addFiles(resolved);
      if (resolved.length === pendingUrls.length)
        storageFilesReadyRef.current = true;
    });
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

  useEffect(() => {
    if (!excalidrawApi || normalizedRef.current) return;
    normalizedRef.current = true;
    const schedule =
      typeof window !== "undefined" && window.requestIdleCallback
        ? window.requestIdleCallback.bind(window)
        : (callback: IdleRequestCallback) =>
            setTimeout(callback, 1) as unknown as number;
    const cancel =
      typeof window !== "undefined" && window.cancelIdleCallback
        ? window.cancelIdleCallback.bind(window)
        : clearTimeout;
    const idleHandle = schedule(async () => {
      try {
        const elements = excalidrawApi
          .getSceneElements()
          .map((element) => ({ ...element }));
        const { changed } = normalizeCanvasElements(elements);
        if (changed) {
          excalidrawApi.updateScene({ elements, captureUpdate: "NONE" });
          const files = await serializeCanvasFiles(
            excalidrawApi.getFiles(),
            initialFilesRef.current,
            accessTokenRef.current,
            projectId,
            canvasId,
            uploadingFilesRef,
          );
          const appState = excalidrawApi.getAppState();
          const content = {
            elements: elements.filter((element) => !element.isDeleted),
            appState: {
              viewBackgroundColor: appState.viewBackgroundColor,
              gridModeEnabled: appState.gridModeEnabled,
            },
            files,
          };
          saveCanvas(
            accessTokenRef.current,
            canvasIdRef.current,
            content,
          ).catch((error) => logCanvasSaveError(canvasIdRef.current, error));
        }
      } catch (error) {
        console.warn("[canvas-editor] normalization failed:", error);
      }
      hydratedRef.current = true;
    });
    return () => cancel(idleHandle);
  }, [excalidrawApi, canvasId, projectId]);

  const handleChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: ExcalidrawAppState) => {
      if (!hydratedRef.current || !storageFilesReadyRef.current) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      pendingSaveRef.current = { elements: [], appState: {}, files: {} };
      saveTimerRef.current = setTimeout(() => {
        const serialized = excalidrawApi
          ? serializeCanvasFiles(
              excalidrawApi.getFiles(),
              initialFilesRef.current,
              accessTokenRef.current,
              projectId,
              canvasId,
              uploadingFilesRef,
            )
          : {};
        const save = (files: Record<string, Record<string, unknown>>) => {
          const content = {
            elements: elements.filter(
              (element) => !element.isDeleted,
            ) as Record<string, unknown>[],
            appState: {
              viewBackgroundColor: appState.viewBackgroundColor,
              gridModeEnabled: appState.gridModeEnabled,
            },
            files,
          };
          pendingSaveRef.current = content;
          saveCanvas(accessTokenRef.current, canvasId, content)
            .then(() => {
              if (pendingSaveRef.current === content)
                pendingSaveRef.current = null;
            })
            .catch((error) => logCanvasSaveError(canvasId, error));
        };
        if (serialized instanceof Promise) void serialized.then(save);
        else save(serialized);
      }, SAVE_DEBOUNCE_MS);

      if (thumbnailTimerRef.current) clearTimeout(thumbnailTimerRef.current);
      thumbnailTimerRef.current = setTimeout(async () => {
        if (!excalidrawApi) return;
        try {
          const { exportToBlob } = await import("@excalidraw/excalidraw");
          const sceneElements = excalidrawApi.getSceneElements();
          if (!sceneElements.length) return;
          const blob = await exportToBlob({
            elements: sceneElements,
            appState: { exportBackground: true },
            files: excalidrawApi.getFiles(),
            mimeType: "image/webp",
            quality: 0.8,
            maxWidthOrHeight: THUMBNAIL_MAX_SIZE,
          });
          await uploadThumbnail(accessTokenRef.current, projectId, blob);
        } catch (error) {
          console.warn(
            "[canvas-editor] thumbnail generation/upload failed:",
            error,
          );
        }
      }, THUMBNAIL_DEBOUNCE_MS);

      if (!onSelectionChangeRef.current) return;
      const selectedIds = appState.selectedElementIds as
        | Record<string, boolean>
        | undefined;
      const files = excalidrawApi?.getFiles() ?? {};
      const imageItems = new Map(
        getCanvasImageItems(elements, files, initialFilesRef.current).map(
          (item) => [item.id, item],
        ),
      );
      const selected = elements
        .filter((element) => selectedIds?.[element.id] && !element.isDeleted)
        .map((element) => {
          const selectedElement: CanvasSelectedElement = {
            id: element.id,
            type: element.type,
            x: element.x ?? 0,
            y: element.y ?? 0,
            width: element.width ?? 0,
            height: element.height ?? 0,
          };
          if (element.type === "text" && element.text)
            selectedElement.text = element.text;
          if (element.type === "image" && element.fileId) {
            selectedElement.fileId = element.fileId;
            const imageItem = imageItems.get(element.id);
            if (imageItem) {
              selectedElement.name = imageItem.name;
              selectedElement.mimeType = imageItem.mimeType;
            }
            const file = files[element.fileId];
            if (file?.dataURL) selectedElement.dataUrl = file.dataURL;
            const customData = element.customData;
            if (customData && typeof customData === "object") {
              const storageUrl = (customData as Record<string, unknown>)
                .storageUrl;
              const title = (customData as Record<string, unknown>).title;
              if (typeof storageUrl === "string")
                selectedElement.storageUrl = storageUrl;
              if (typeof title === "string") selectedElement.name = title;
            }
            const initial = initialFilesRef.current[element.fileId];
            if (
              !selectedElement.storageUrl &&
              typeof initial?.storageUrl === "string"
            )
              selectedElement.storageUrl = initial.storageUrl;
            if (typeof initial?.mimeType === "string")
              selectedElement.mimeType = initial.mimeType;
            if (typeof file?.mimeType === "string")
              selectedElement.mimeType = file.mimeType;
          }
          return selectedElement;
        });
      const previous = prevSelectionRef.current;
      const changed =
        selected.length !== previous.length ||
        selected.some((element, index) => {
          const prior = previous[index];
          return (
            !prior ||
            element.id !== prior.id ||
            element.type !== prior.type ||
            element.fileId !== prior.fileId ||
            element.dataUrl !== prior.dataUrl ||
            element.storageUrl !== prior.storageUrl ||
            element.name !== prior.name ||
            element.mimeType !== prior.mimeType ||
            element.text !== prior.text
          );
        });
      if (changed) {
        prevSelectionRef.current = selected;
        onSelectionChangeRef.current(selected);
      }
    },
    [canvasId, projectId, excalidrawApi],
  );

  useEffect(() => {
    const flush = () => {
      if (
        !pendingSaveRef.current ||
        !excalidrawApi ||
        !hydratedRef.current ||
        !storageFilesReadyRef.current
      )
        return;
      const sceneElements = excalidrawApi.getSceneElements();
      if (
        sceneElements.filter((element) => !element.isDeleted).length === 0 &&
        initialElementCountRef.current > 0
      )
        return;
      const payload = {
        elements: sceneElements.filter((element) => !element.isDeleted),
        appState: {
          viewBackgroundColor: excalidrawApi.getAppState().viewBackgroundColor,
          gridModeEnabled: excalidrawApi.getAppState().gridModeEnabled,
        },
        files: Object.fromEntries(
          Object.entries(excalidrawApi.getFiles()).flatMap(([fileId, file]) => {
            const marker = initialFilesRef.current[fileId]?.dataURL;
            return typeof marker === "string" && marker.startsWith("oss://")
              ? [
                  [
                    fileId,
                    {
                      id: fileId,
                      dataURL: marker,
                      mimeType: file.mimeType,
                      created: file.created,
                    },
                  ],
                ]
              : [];
          }),
        ),
      };
      saveCanvas(accessTokenRef.current, canvasIdRef.current, payload).catch(
        (error) => logCanvasSaveError(canvasIdRef.current, error),
      );
      pendingSaveRef.current = null;
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (uploadingFilesRef.current.size > 0) {
        event.preventDefault();
        event.returnValue = "Files are still uploading.";
        return;
      }
      flush();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (thumbnailTimerRef.current) clearTimeout(thumbnailTimerRef.current);
      flush();
    };
  }, [excalidrawApi]);

  return { excalidrawApi, inlineFiles, handleExcalidrawApi, handleChange };
}

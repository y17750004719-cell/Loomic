import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  type ElementConnection,
  filterCanvasConnections,
  stripElementConnections,
} from "@loomic/shared";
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
const RETRY_MS = 3000;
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

function generatedImageElementIds(
  elements: readonly Record<string, unknown>[],
): string[] {
  return elements.flatMap((element) => {
    const customData = element.customData;
    return element.type === "image" &&
      typeof element.id === "string" &&
      typeof customData === "object" &&
      customData !== null &&
      !Array.isArray(customData) &&
      (customData as Record<string, unknown>).source === "generated"
      ? [element.id]
      : [];
  });
}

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

function storedFileMarker(
  fileId: string,
  elements: readonly ExcalidrawElement[],
  initialFiles: Record<string, Record<string, unknown>>,
): string | undefined {
  const marker = initialFiles[fileId]?.dataURL;
  if (typeof marker === "string" && marker.startsWith("oss://")) return marker;
  const assetId = elements.find(
    (element) =>
      element.type === "image" &&
      !element.isDeleted &&
      element.fileId === fileId &&
      typeof element.customData?.assetId === "string",
  )?.customData?.assetId;
  return typeof assetId === "string" ? `oss://${assetId}` : undefined;
}

function serializeCanvasFiles(
  rawFiles: Record<string, ExcalidrawFile>,
  elements: readonly ExcalidrawElement[],
  initialFiles: Record<string, Record<string, unknown>>,
  accessToken: string,
  projectId: string,
  canvasId: string,
  uploadingFilesRef: React.MutableRefObject<Set<string>>,
) {
  const files: Record<string, Record<string, unknown>> = {};
  const uploads: Promise<void>[] = [];
  for (const [id, file] of Object.entries(rawFiles)) {
    const marker = storedFileMarker(id, elements, initialFiles);
    if (marker) {
      files[id] = {
        id: file.id,
        dataURL: marker,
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
          throw error;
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
  initialVersion?: number | undefined;
  initialContent: InitialContent;
  connections?: readonly ElementConnection[];
  onApiReady?: (api: ExcalidrawApi) => void;
  onSelectionChange?: (elements: CanvasSelectedElement[]) => void;
}) {
  const {
    canvasId,
    projectId,
    accessToken,
    initialVersion,
    initialContent,
    connections = [],
    onApiReady,
    onSelectionChange,
  } = options;
  const [excalidrawApi, setExcalidrawApi] = useState<ExcalidrawApi | null>(
    null,
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const reportSaveError = useCallback(
    (error: unknown) => {
      logCanvasSaveError(canvasId, error);
      if (mountedRef.current)
        setSaveError(
          "画布保存失败，修改仍保留在当前页面。请检查网络后继续编辑以重试。",
        );
    },
    [canvasId],
  );
  const accessTokenRef = useRef(accessToken);
  accessTokenRef.current = accessToken;
  const canvasIdRef = useRef(canvasId);
  canvasIdRef.current = canvasId;
  const connectionsRef = useRef<readonly ElementConnection[]>(connections);
  connectionsRef.current = connections;
  const savedGeneratedImagesRef = useRef({
    canvasId,
    ids: new Set(generatedImageElementIds(initialContent.elements)),
  });
  useEffect(() => {
    if (savedGeneratedImagesRef.current.canvasId !== canvasId) {
      savedGeneratedImagesRef.current = {
        canvasId,
        ids: new Set(),
      };
    }
    for (const id of generatedImageElementIds(initialContent.elements)) {
      savedGeneratedImagesRef.current.ids.add(id);
    }
  }, [canvasId, initialContent.elements]);
  const initialFilesRef = useRef(initialContent.files);
  useEffect(() => {
    initialFilesRef.current = {
      ...initialFilesRef.current,
      ...initialContent.files,
    };
  }, [initialContent.files]);
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbnailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const normalizedRef = useRef(false);
  const hydratedRef = useRef(false);
  const savingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const versionRef = useRef(initialVersion);
  const observedVersionRef = useRef({ canvasId, version: initialVersion });
  useEffect(() => {
    if (observedVersionRef.current.canvasId !== canvasId) {
      observedVersionRef.current = { canvasId, version: initialVersion };
      versionRef.current = initialVersion;
    } else if (observedVersionRef.current.version !== initialVersion) {
      const previousVersion = observedVersionRef.current.version;
      observedVersionRef.current.version = initialVersion;
      versionRef.current = Math.max(
        versionRef.current ?? 0,
        initialVersion ?? 0,
      );
      if (
        initialVersion !== undefined &&
        (previousVersion === undefined || initialVersion > previousVersion)
      ) {
        pendingSaveRef.current = null;
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
      }
    }
  }, [canvasId, initialVersion]);
  const uploadingFilesRef = useRef(new Set<string>());
  const storageFilesReadyRef = useRef(false);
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
    return { inlineFiles: inline, pendingUrls: pending };
  }, [initialContent.files]);
  const [loadedUrls, setLoadedUrls] = useState<typeof pendingUrls | null>(null);
  storageFilesReadyRef.current =
    pendingUrls.length === 0 || loadedUrls === pendingUrls;

  useEffect(() => {
    if (!excalidrawApi || pendingUrls.length === 0) return;
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const loadFiles = async () => {
      const files = await Promise.all(
        pendingUrls.map(async ({ fileId, url, meta }) => {
          try {
            const dataURL = await fetchAsDataURL(url, controller.signal);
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
      );
      if (cancelled) return;
      const resolved = files.filter(
        (file): file is ExcalidrawFile => file !== null,
      );
      if (resolved.length > 0) excalidrawApi.addFiles(resolved);
      if (resolved.length === pendingUrls.length) setLoadedUrls(pendingUrls);
      else {
        setSaveError("画布图片加载失败，正在重试；加载完成后会继续保存。");
        retryTimer = setTimeout(() => void loadFiles(), RETRY_MS);
      }
    };
    void loadFiles();
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(retryTimer);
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
    const schedule =
      typeof window !== "undefined" && window.requestIdleCallback
        ? window.requestIdleCallback.bind(window)
        : (callback: IdleRequestCallback) =>
            setTimeout(callback, 1) as unknown as number;
    const cancel =
      typeof window !== "undefined" && window.cancelIdleCallback
        ? window.cancelIdleCallback.bind(window)
        : clearTimeout;
    const idleHandle = schedule(() => {
      normalizedRef.current = true;
      try {
        const elements = excalidrawApi
          .getSceneElements()
          .map((element) => ({ ...element }));
        const { changed } = normalizeCanvasElements(elements);
        if (changed) {
          excalidrawApi.updateScene({ elements, captureUpdate: "NONE" });
        }
      } catch (error) {
        reportSaveError(error);
      }
      hydratedRef.current = true;
      setHydrated(true);
    });
    return () => cancel(idleHandle);
  }, [excalidrawApi, reportSaveError]);

  const savePending = useCallback(async () => {
    if (
      savingRef.current ||
      !hydratedRef.current ||
      !storageFilesReadyRef.current ||
      !excalidrawApi
    )
      return;
    savingRef.current = true;
    try {
      while (pendingSaveRef.current) {
        const pending = pendingSaveRef.current;
        const files: Record<string, Record<string, unknown>> = {
          ...initialFilesRef.current,
          ...(await serializeCanvasFiles(
            excalidrawApi.getFiles(),
            excalidrawApi.getSceneElements(),
            initialFilesRef.current,
            accessTokenRef.current,
            projectId,
            canvasId,
            uploadingFilesRef,
          )),
        };
        for (const element of pending.elements) {
          if (
            element.type === "image" &&
            typeof element.fileId === "string" &&
            !files[element.fileId]?.dataURL &&
            !files[element.fileId]?.storageUrl
          ) {
            throw new Error(`Missing canvas file: ${element.fileId}`);
          }
        }
        const content = {
          ...pending,
          files,
          connections: filterCanvasConnections(
            pending.elements,
            connectionsRef.current,
          ),
        };
        const generatedImageIds = generatedImageElementIds(pending.elements);
        const notifySync = generatedImageIds.some(
          (id) => !savedGeneratedImagesRef.current.ids.has(id),
        );
        const result = notifySync
          ? await saveCanvas(
              accessTokenRef.current,
              canvasId,
              content,
              versionRef.current,
              true,
            )
          : await saveCanvas(
              accessTokenRef.current,
              canvasId,
              content,
              versionRef.current,
            );
        if (result)
          versionRef.current = Math.max(
            versionRef.current ?? 0,
            result.version,
          );
        initialFilesRef.current = { ...initialFilesRef.current, ...files };
        for (const id of generatedImageIds) {
          savedGeneratedImagesRef.current.ids.add(id);
        }
        if (mountedRef.current) setSaveError(null);
        if (pendingSaveRef.current === pending) pendingSaveRef.current = null;
      }
    } catch (error) {
      if (!mountedRef.current) return;
      reportSaveError(error);
      if (
        error instanceof ApiApplicationError &&
        error.code === "canvas_version_conflict"
      ) {
        setSaveError(
          "画布已在其他位置更新。当前修改仍保留在页面，请先备份修改再刷新画布。",
        );
      } else {
        saveTimerRef.current = setTimeout(() => void savePending(), RETRY_MS);
      }
    } finally {
      savingRef.current = false;
    }
  }, [canvasId, projectId, excalidrawApi, reportSaveError]);

  const previousConnectionsRef = useRef(connections);
  useEffect(() => {
    if (previousConnectionsRef.current === connections) return;
    previousConnectionsRef.current = connections;
    void savePending();
  }, [connections, savePending]);

  const handleChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: ExcalidrawAppState) => {
      if (!hydratedRef.current || !storageFilesReadyRef.current) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      pendingSaveRef.current = {
        elements: stripElementConnections(
          elements.filter((element) => !element.isDeleted),
        ),
        appState: {
          viewBackgroundColor: appState.viewBackgroundColor,
          gridModeEnabled: appState.gridModeEnabled,
          zoom: appState.zoom,
          scrollX: appState.scrollX,
          scrollY: appState.scrollY,
        },
        files: {},
      };
      saveTimerRef.current = setTimeout(
        () => void savePending(),
        SAVE_DEBOUNCE_MS,
      );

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
    [projectId, excalidrawApi, savePending],
  );

  useEffect(() => {
    const flush = () => {
      if (
        !pendingSaveRef.current ||
        savingRef.current ||
        !excalidrawApi ||
        !hydratedRef.current ||
        !storageFilesReadyRef.current
      )
        return;
      const sceneElements = excalidrawApi.getSceneElements();
      const payload = {
        elements: stripElementConnections(
          sceneElements.filter((element) => !element.isDeleted),
        ),
        appState: {
          viewBackgroundColor: excalidrawApi.getAppState().viewBackgroundColor,
          gridModeEnabled: excalidrawApi.getAppState().gridModeEnabled,
          zoom: excalidrawApi.getAppState().zoom,
          scrollX: excalidrawApi.getAppState().scrollX,
          scrollY: excalidrawApi.getAppState().scrollY,
        },
        files: {
          ...initialFilesRef.current,
          ...Object.fromEntries(
            Object.entries(excalidrawApi.getFiles()).map(([fileId, file]) => {
              const marker = storedFileMarker(
                fileId,
                sceneElements,
                initialFilesRef.current,
              );
              return marker
                ? [
                    fileId,
                    {
                      id: fileId,
                      dataURL: marker,
                      mimeType: file.mimeType,
                      created: file.created,
                    },
                  ]
                : [fileId, file];
            }),
          ),
        } as Record<string, Record<string, unknown>>,
        connections: filterCanvasConnections(
          sceneElements,
          connectionsRef.current,
        ),
      };
      for (const element of payload.elements) {
        if (
          element.type === "image" &&
          typeof element.fileId === "string" &&
          !payload.files[element.fileId]?.dataURL &&
          !payload.files[element.fileId]?.storageUrl
        )
          return;
      }
      const pending = pendingSaveRef.current;
      savingRef.current = true;
      saveCanvas(
        accessTokenRef.current,
        canvasIdRef.current,
        payload,
        versionRef.current,
      )
        .then((result) => {
          if (result)
            versionRef.current = Math.max(
              versionRef.current ?? 0,
              result.version,
            );
          if (pendingSaveRef.current === pending) pendingSaveRef.current = null;
        })
        .catch(reportSaveError)
        .finally(() => {
          savingRef.current = false;
          if (mountedRef.current && pendingSaveRef.current !== pending)
            void savePending();
        });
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
  }, [excalidrawApi, reportSaveError, savePending]);

  const scheduleReadySave = useCallback(() => {
    if (!excalidrawApi) return;
    handleChange(excalidrawApi.getSceneElements(), excalidrawApi.getAppState());
  }, [excalidrawApi, handleChange]);

  useEffect(() => {
    if (!hydrated || (pendingUrls.length > 0 && loadedUrls !== pendingUrls))
      return;
    scheduleReadySave();
  }, [hydrated, loadedUrls, pendingUrls, scheduleReadySave]);

  return {
    excalidrawApi,
    inlineFiles,
    saveError,
    handleExcalidrawApi,
    handleChange,
  };
}

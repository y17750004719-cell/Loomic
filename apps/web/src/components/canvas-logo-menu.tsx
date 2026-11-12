"use client";

import {
  createExcalidrawImageElement,
  getViewportCenter,
  scaleToFit,
} from "@/lib/canvas-elements";
import type { ExcalidrawApi, ExcalidrawElement } from "@/lib/excalidraw-types";
import { useCallback } from "react";
import { CanvasProjectMenu } from "./canvas/canvas-project-menu";

interface CanvasLogoMenuProps {
  accessToken: string;
  projectId: string;
  canvasId: string;
  excalidrawApi: ExcalidrawApi | null;
}

function dispatchKeyToExcalidraw(
  key: string,
  opts: { metaKey?: boolean; shiftKey?: boolean } = {},
) {
  const el = document.querySelector(".excalidraw-container");
  if (!el) return;
  el.dispatchEvent(
    new KeyboardEvent("keydown", {
      key,
      code: `Key${key.toUpperCase()}`,
      metaKey: opts.metaKey ?? false,
      ctrlKey: opts.metaKey ?? false,
      shiftKey: opts.shiftKey ?? false,
      bubbles: true,
      cancelable: true,
    }),
  );
}

function generateFileId(): string {
  return (
    Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)
  ).slice(0, 20);
}

export function CanvasLogoMenu({
  accessToken,
  projectId,
  excalidrawApi,
}: CanvasLogoMenuProps) {
  const handleDuplicateElements = useCallback(() => {
    if (!excalidrawApi) return;
    const appState = excalidrawApi.getAppState();
    const selectedIds: Record<string, boolean> =
      appState.selectedElementIds ?? {};
    const allElements = excalidrawApi.getSceneElements();
    const selected = allElements.filter(
      (el: ExcalidrawElement) => selectedIds[el.id] && !el.isDeleted,
    );

    if (!selected.length) return;

    const OFFSET = 10;
    const newSelectedIds: Record<string, boolean> = {};
    const clones = selected.map((el: ExcalidrawElement) => {
      const newId = generateFileId();
      newSelectedIds[newId] = true;
      return { ...el, id: newId, x: el.x + OFFSET, y: el.y + OFFSET };
    });

    excalidrawApi.updateScene({
      elements: [...allElements, ...clones],
      appState: { selectedElementIds: newSelectedIds },
      captureUpdate: "IMMEDIATELY",
    });
  }, [excalidrawApi]);

  const handleFileImport = useCallback(
    (file: File) => {
      if (!excalidrawApi) return;

      const reader = new FileReader();
      reader.onload = () => {
        const dataURL = reader.result as string;
        const img = new Image();
        img.onload = () => {
          const fileId = generateFileId();

          excalidrawApi.addFiles([
            {
              id: fileId,
              dataURL,
              mimeType: file.type || "image/png",
              created: Date.now(),
            },
          ]);

          const scaled = scaleToFit(img.width, img.height, 600);
          const center = getViewportCenter(excalidrawApi.getAppState());
          const x = center.x - scaled.width / 2;
          const y = center.y - scaled.height / 2;

          const element = createExcalidrawImageElement({
            fileId,
            x,
            y,
            width: scaled.width,
            height: scaled.height,
            title: file.name,
          });

          excalidrawApi.updateScene({
            elements: [...excalidrawApi.getSceneElements(), element],
            captureUpdate: "IMMEDIATELY",
          });
        };
        img.src = dataURL;
      };
      reader.readAsDataURL(file);
    },
    [excalidrawApi],
  );

  return (
    <CanvasProjectMenu
      accessToken={accessToken}
      projectId={projectId}
      actions={{
        importImage: handleFileImport,
        undo: () => dispatchKeyToExcalidraw("z", { metaKey: true }),
        redo: () =>
          dispatchKeyToExcalidraw("z", { metaKey: true, shiftKey: true }),
        duplicate: handleDuplicateElements,
        fitAll: () => excalidrawApi?.scrollToContent(),
      }}
    />
  );
}

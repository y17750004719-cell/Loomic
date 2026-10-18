"use client";

import "@excalidraw/excalidraw/index.css";

import { useTheme } from "next-themes";
import dynamic from "next/dynamic";
import { memo, useCallback } from "react";

import { useCanvasPersistence } from "../hooks/use-canvas-persistence";
import { isVideoUrl } from "../lib/canvas-elements";
import { toExcalidrawInitialData } from "../lib/excalidraw-types";
import type { ExcalidrawApi, ExcalidrawElement } from "../lib/excalidraw-types";
import { CanvasToolMenu } from "./canvas-tool-menu";
import { VideoCanvasElement } from "./canvas/video-canvas-element";
import { ErrorBoundary } from "./error-boundary";

const Excalidraw = dynamic(
  () => import("@excalidraw/excalidraw").then((mod) => mod.Excalidraw),
  { ssr: false },
);

export type { CanvasSelectedElement } from "../hooks/use-canvas-persistence";
import type { CanvasSelectedElement } from "../hooks/use-canvas-persistence";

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
  const { excalidrawApi, inlineFiles, handleExcalidrawApi, handleChange } =
    useCanvasPersistence({
      canvasId,
      projectId,
      accessToken,
      initialContent,
      ...(onApiReady ? { onApiReady } : {}),
      ...(onSelectionChange ? { onSelectionChange } : {}),
    });
  const renderEmbeddable = useCallback(
    (element: ExcalidrawElement, _appState: unknown) => {
      const link = element.link;
      if (typeof link !== "string" || !isVideoUrl(link)) return null;
      return (
        <VideoCanvasElement
          src={link}
          width={element.width ?? 640}
          height={element.height ?? 360}
        />
      );
    },
    [],
  );
  const validateEmbeddable = useCallback(() => true, []);

  return (
    <ErrorBoundary
      onError={(error) =>
        console.error("[canvas-editor] render crashed:", error)
      }
    >
      <div className="relative h-full w-full">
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

const MemoizedCanvasToolMenu = memo(CanvasToolMenu);

"use client";

import type { ElementConnection } from "@loomic/shared";
import { ImageUp, Loader2 } from "lucide-react";
import { memo } from "react";
import { CanvasToolbar } from "./canvas/canvas-toolbar";

import { useCanvasToolMenuState } from "../hooks/use-canvas-tool-menu-state";
import { getImageGeneratorData } from "../lib/canvas-image-generator";
import type { ExcalidrawApi } from "../lib/excalidraw-types";
import { ImageGeneratorPanel } from "./canvas/image-generator-panel";
import { VideoGeneratorPanel } from "./canvas/video-generator-panel";
import { VideoPlayerPanel } from "./canvas/video-player-panel";

type CanvasToolMenuProps = {
  accessToken: string;
  projectId: string;
  canvasId: string;
  excalidrawApi: ExcalidrawApi;
  leftPanelOpen?: boolean;
  chatOpen?: boolean;
  sidebarWidth?: number;
  connections?: readonly ElementConnection[];
  imagePickerTargetId?: string | null;
  onSelectFromCanvas?: ((elementId: string) => void) | undefined;
  onDeleteConnection?: ((connectionId: string) => void) | undefined;
};

const GeneratingOverlay = memo(function GeneratingOverlay({
  screenX,
  screenY,
  screenW,
  screenH,
  angle,
  isImage,
  model,
}: {
  id: string;
  screenX: number;
  screenY: number;
  screenW: number;
  screenH: number;
  angle: number;
  isImage: boolean;
  model?: string;
}) {
  return (
    <output
      aria-label="生成状态"
      className="pointer-events-none absolute z-10 overflow-hidden rounded-lg"
      style={{
        left: screenX,
        top: screenY,
        width: screenW,
        height: screenH,
        transform: `rotate(${angle}rad)`,
      }}
    >
      {isImage ? (
        <span className="absolute inset-0 flex items-center justify-center bg-muted">
          <Loader2
            aria-hidden="true"
            className="size-6 animate-spin text-muted-foreground"
          />
        </span>
      ) : (
        <>
          <span className="absolute inset-0 flex flex-col items-center justify-center bg-muted">
            <ImageUp
              aria-hidden="true"
              className="size-12 text-muted-foreground/40"
            />
            {model && (
              <span className="mt-2 rounded-full bg-foreground/5 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {model
                  .split("/")
                  .pop()
                  ?.split("-")
                  .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
                  .join(" ")}
              </span>
            )}
            <span className="mt-1 text-[11px] text-muted-foreground">
              Generating...
            </span>
          </span>
          <span className="absolute inset-0 animate-shimmer-scan">
            <span
              className="block h-full w-1/2"
              style={{
                background:
                  "linear-gradient(110deg, transparent 0%, rgba(255,255,255,0.5) 50%, transparent 100%)",
              }}
            />
          </span>
        </>
      )}
    </output>
  );
});

export function CanvasToolMenu({
  accessToken,
  projectId,
  canvasId,
  excalidrawApi,
  leftPanelOpen,
  chatOpen,
  sidebarWidth = 400,
  connections = [],
  imagePickerTargetId,
  onSelectFromCanvas,
  onDeleteConnection,
}: CanvasToolMenuProps) {
  const state = useCanvasToolMenuState(excalidrawApi, connections);
  // Keep running requests mounted when their settings panel is deselected.
  const imagePanelIds = new Set([
    ...state.generatingElements
      .filter((element) => element.isImage)
      .map((element) => element.id),
    ...(state.activeGeneratorId ? [state.activeGeneratorId] : []),
    ...(imagePickerTargetId ? [imagePickerTargetId] : []),
  ]);

  return (
    <>
      <CanvasToolbar
        activeTool={state.activeTool}
        onToolChange={state.handleToolChange}
        onCreateImage={state.handleCreateImageGenerator}
        onCreateVideo={state.handleCreateVideoGenerator}
        imageActive={Boolean(state.activeGeneratorId)}
        videoActive={Boolean(state.activeVideoGenId)}
        leftPanelOpen={leftPanelOpen ?? false}
        chatOpen={chatOpen ?? false}
        sidebarWidth={sidebarWidth}
      />

      {[...imagePanelIds].map((elementId) => {
        const element = excalidrawApi
          .getSceneElements()
          .find((element) => element.id === elementId && !element.isDeleted);
        const data = element && getImageGeneratorData(element);
        if (!element || !data) return null;
        return (
          <ImageGeneratorPanel
            key={elementId}
            projectId={projectId}
            canvasId={canvasId}
            elementId={elementId}
            elementBounds={element}
            data={data}
            hidden={
              state.activeGeneratorId !== elementId &&
              imagePickerTargetId !== elementId
            }
            excalidrawApi={excalidrawApi}
            accessToken={accessToken}
            canvasScrollZoom={state.canvasScrollZoom}
            connections={connections}
            canvasPickerActive={imagePickerTargetId === elementId}
            onSelectFromCanvas={onSelectFromCanvas}
            onDeleteConnection={onDeleteConnection}
            onClose={() => state.closeImageGenerator(elementId)}
          />
        );
      })}
      {state.activeVideoGenId && state.videoGenData && state.videoGenBounds && (
        <VideoGeneratorPanel
          elementId={state.activeVideoGenId}
          elementBounds={state.videoGenBounds}
          data={state.videoGenData}
          excalidrawApi={excalidrawApi}
          accessToken={accessToken}
          canvasScrollZoom={state.canvasScrollZoom}
          connections={connections}
          onClose={state.closeVideoGenerator}
        />
      )}
      {state.activeVideoPlayerId &&
        state.videoPlayerData &&
        state.videoPlayerBounds && (
          <VideoPlayerPanel
            elementId={state.activeVideoPlayerId}
            elementBounds={state.videoPlayerBounds}
            videoUrl={state.videoPlayerData.videoUrl}
            mimeType={state.videoPlayerData.mimeType}
            {...(state.videoPlayerData.durationSeconds != null
              ? { durationSeconds: state.videoPlayerData.durationSeconds }
              : {})}
            {...(state.videoPlayerData.title != null
              ? { title: state.videoPlayerData.title }
              : {})}
            canvasScrollZoom={state.canvasScrollZoom}
            onClose={state.closeVideoPlayer}
          />
        )}
      {state.generatingElements.map((element) => (
        <GeneratingOverlay key={element.id} {...element} />
      ))}
    </>
  );
}

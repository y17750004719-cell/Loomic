"use client";

import type { ElementConnection } from "@loomic/shared";
import {
  ArrowUpRight,
  Circle,
  Hand,
  ImageUp,
  Loader2,
  Minus,
  MousePointer2,
  Pencil,
  Sparkles,
  Square,
  Type,
  Video,
} from "lucide-react";
import { memo } from "react";

import { useCanvasToolMenuState } from "../hooks/use-canvas-tool-menu-state";
import { getImageGeneratorData } from "../lib/canvas-image-generator";
import type { ExcalidrawApi } from "../lib/excalidraw-types";
import { ImageGeneratorPanel } from "./canvas/image-generator-panel";
import { VideoGeneratorPanel } from "./canvas/video-generator-panel";
import { VideoPlayerPanel } from "./canvas/video-player-panel";

type ToolType =
  | "hand"
  | "selection"
  | "rectangle"
  | "ellipse"
  | "arrow"
  | "line"
  | "freedraw"
  | "text"
  | "image";
type ToolGroup =
  | { kind: "tool"; type: ToolType }
  | { kind: "separator"; id: string };
const TOOL_GROUPS: ToolGroup[] = [
  { kind: "tool", type: "hand" },
  { kind: "tool", type: "selection" },
  { kind: "separator", id: "separator-1" },
  { kind: "tool", type: "rectangle" },
  { kind: "tool", type: "ellipse" },
  { kind: "tool", type: "arrow" },
  { kind: "tool", type: "line" },
  { kind: "tool", type: "freedraw" },
  { kind: "separator", id: "separator-2" },
  { kind: "tool", type: "text" },
  { kind: "tool", type: "image" },
];
const TOOL_ICONS: Record<
  ToolType,
  React.ComponentType<{ className?: string }>
> = {
  hand: Hand,
  selection: MousePointer2,
  rectangle: Square,
  ellipse: Circle,
  arrow: ArrowUpRight,
  line: Minus,
  freedraw: Pencil,
  text: Type,
  image: ImageUp,
};
const TOOL_LABELS: Record<ToolType, string> = {
  hand: "拖拽画布 (H)",
  selection: "选择 (V)",
  rectangle: "矩形 (R)",
  ellipse: "椭圆 (O)",
  arrow: "箭头 (A)",
  line: "直线 (L)",
  freedraw: "画笔 (P)",
  text: "文字 (T)",
  image: "图片 (9)",
};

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
      <div
        className="absolute bottom-5 z-30 flex items-center gap-0.5 rounded-xl border border-border bg-card/75 p-1 shadow-card backdrop-blur-lg transition-[left,transform] duration-200"
        style={{
          left: leftPanelOpen ? "calc(140px + 50%)" : "50%",
          transform: chatOpen
            ? `translateX(calc(-50% - ${sidebarWidth / 2}px))`
            : "translateX(-50%)",
        }}
      >
        {TOOL_GROUPS.map((tool) => {
          if (tool.kind === "separator")
            return <div key={tool.id} className="mx-0.5 h-6 w-px bg-border" />;
          const Icon = TOOL_ICONS[tool.type];
          const active = state.activeTool === tool.type;
          return (
            <button
              key={tool.type}
              type="button"
              title={TOOL_LABELS[tool.type]}
              aria-label={TOOL_LABELS[tool.type]}
              onMouseDown={(event) => {
                event.preventDefault();
                state.handleToolChange(tool.type);
              }}
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${active ? "bg-foreground/[0.08] text-foreground" : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"}`}
            >
              <Icon className="size-4" />
            </button>
          );
        })}
        <div className="mx-0.5 h-6 w-px bg-border" />
        <button
          type="button"
          title="AI 生成图片"
          aria-label="AI 生成图片"
          onClick={state.handleCreateImageGenerator}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${state.activeGeneratorId ? "bg-foreground/[0.08] text-foreground" : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"}`}
        >
          <Sparkles className="size-4" />
        </button>
        <button
          type="button"
          title="AI 生成视频"
          aria-label="AI 生成视频"
          onClick={state.handleCreateVideoGenerator}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${state.activeVideoGenId ? "bg-foreground/[0.08] text-foreground" : "text-foreground/60 hover:bg-foreground/[0.04] hover:text-foreground"}`}
        >
          <Video className="size-4" />
        </button>
      </div>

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

"use client";
import { AgentOpenButton } from "@/components/canvas/agent-open-button";
import {
  type CanvasMenuActions,
  CanvasProjectMenu,
} from "@/components/canvas/canvas-project-menu";
import { ChatSidebar } from "@/components/chat-sidebar";
import { EditableProjectName } from "@/components/editable-project-name";
import { useToast } from "@/components/toast";
import type { CanvasImageItem } from "@/lib/canvas-transform";
import type {
  CanvasVisibleBounds,
  ImageArtifact,
  VideoArtifact,
} from "@loomic/shared";
import { useCallback, useEffect } from "react";
import type { WorkflowCanvasProps } from "./types";

export function WorkflowWorkspaceChrome({
  props,
  actions,
  chatOpen,
  setChatOpen,
  onWidthChange,
  getCanvasVisibleBounds,
  images,
  selectedImageIds,
  flush,
  beforeSend,
  syncRemote,
}: {
  props: WorkflowCanvasProps;
  actions: CanvasMenuActions;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  onWidthChange: (width: number) => void;
  getCanvasVisibleBounds?: (() => CanvasVisibleBounds | undefined) | undefined;
  images: CanvasImageItem[];
  selectedImageIds: string[];
  flush: () => Promise<void>;
  beforeSend?: () =>
    | Promise<void>
    | Promise<ReadonlyMap<string, string | null>>;
  syncRemote: () => Promise<void>;
}) {
  const { canvas, accessToken, projectName, ws } = props;
  const { error: toastError } = useToast();
  const sync = useCallback(async () => {
    try {
      await syncRemote();
    } catch (error) {
      toastError(
        error instanceof Error ? error.message : "画布同步失败，请重试。",
      );
    }
  }, [syncRemote, toastError]);
  const onGenerated = useCallback(
    async (artifact: ImageArtifact | VideoArtifact) => {
      await sync();
      if (artifact.canvasInsertError) toastError(artifact.canvasInsertError);
    },
    [sync, toastError],
  );
  useEffect(() => {
    const focus = () => {
      if (document.visibilityState === "visible") void sync();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [sync]);
  useEffect(() => {
    if (ws?.connected) void sync();
  }, [ws?.connected, sync]);
  return (
    <>
      <div className="absolute top-3 left-3 z-20 flex items-center gap-2">
        <CanvasProjectMenu
          accessToken={accessToken}
          projectId={canvas.projectId}
          beforeLeave={flush}
          actions={actions}
        />
        <EditableProjectName
          accessToken={accessToken}
          projectId={canvas.projectId}
          initialName={projectName}
        />
      </div>
      <AgentOpenButton open={chatOpen} onOpen={() => setChatOpen(true)} />
      {ws && (
        <ChatSidebar
          accessToken={accessToken}
          canvasId={canvas.id}
          open={chatOpen}
          onToggle={() => setChatOpen(!chatOpen)}
          ws={ws}
          onWidthChange={onWidthChange}
          getCanvasVisibleBounds={getCanvasVisibleBounds}
          beforeSend={beforeSend ?? flush}
          initialPrompt={props.initialPrompt}
          initialSessionId={props.initialSessionId}
          {...(props.onSessionChange
            ? { onSessionChange: props.onSessionChange }
            : {})}
          onImageGenerated={onGenerated}
          onVideoGenerated={onGenerated}
          onCanvasSync={sync}
          onRequestCanvasImages={() => images}
          selectedCanvasImageIds={selectedImageIds}
        />
      )}
    </>
  );
}
